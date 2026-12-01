/**
 * 읽기 전용 파일 접근 계층(design.md 6절 "절대 열지 않는 파일", 2차 방어).
 *
 * - 모든 읽기는 거부 목록 검사 → 크기 상한 → 실제 읽기 순서로 진행한다.
 * - 오류는 짧은 한국어 reason과 코드만 남기고, 예외 원문은 절대 밖으로
 *   내보내지 않는다.
 * - accessLog에는 내용을 실제로 읽은 파일만 기록한다(이후 "파일 열기" 허용
 *   경로 판정의 근거).
 */
import { lstat as nodeLstat, readlink as nodeReadlink, readFile as nodeReadFile, readdir as nodeReaddir, realpath as nodeRealpath, stat as nodeStat } from 'node:fs/promises';
import type { ErrorCode } from '@ai-env/schema';
import { realpathOrNull } from './safe-fs-realpath';

/** 스키마 ErrorCode에 ENOTDIR을 더한 값. 스키마에는 ENOTDIR이 없어 로컬에서만 확장한다. */
export type FsErrorCode = ErrorCode | 'ENOTDIR';

export type FsStat = { isFile: boolean; isDirectory: boolean; isSymlink: boolean; size: number };
export type DirEntry = { name: string; isFile: boolean; isDirectory: boolean; isSymlink: boolean };
export type LinkInfo = { isSymlink: boolean; raw?: string; realPath?: string; broken: boolean; loop: boolean };
export type FsError = { reason: string; code: FsErrorCode; path?: string };
export type Res<T> = { ok: true; value: T } | { ok: false; error: FsError };

export interface SafeFs {
  lstat(p: string): Promise<FsStat | null>;
  readText(p: string, o?: { maxBytes?: number }): Promise<Res<string>>;
  readDir(p: string): Promise<Res<DirEntry[]>>;
  resolveLink(p: string): Promise<LinkInfo>;
  /** 경로 전체를 해석한다(symlink 체인 포함). 실패 시 null, 내용 읽기 아님. */
  realpath(p: string): Promise<string | null>;
  /** 내용을 실제로 읽은 파일 경로만 담는다(기록 순서 유지). */
  readonly accessLog: readonly string[];
}

/** 기본 크기 상한 2MB(design.md 6절). */
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;

/**
 * 읽으면 안 되는 경로인지 판별한다.
 *
 * - basename 기준(대소문자 무시): history*, *.jsonl, *.sqlite(-wal/-shm),
 *   auth.json, *oauth*, *key*.sh, .env, .env.*, *token*.json, *creds*,
 *   *credentials*, *accounts*.json, *.pem, installation_id, *.bak*, *.backup.*
 * - 디렉터리 세그먼트 기준은 `sessions` 하나뿐이다. 경로 중간 세그먼트가
 *   `sessions`면 거부한다. 이유: 이름에 oauth 등이 든 skill 폴더는 막지 않기
 *   위해서다.
 */
export function isDenied(p: string): boolean {
  const segments = p.split('/').filter((s) => s.length > 0);
  const base = (segments[segments.length - 1] ?? '').toLowerCase();
  if (base === 'auth.json' || base === 'installation_id' || base === '.env') return true;
  if (base.startsWith('.env.')) return true;
  if (base.startsWith('history')) return true;
  if (base.endsWith('.jsonl')) return true;
  if (base.endsWith('.sqlite') || base.endsWith('.sqlite-wal') || base.endsWith('.sqlite-shm')) return true;
  if (base.endsWith('.pem')) return true;
  if (base.includes('oauth')) return true;
  if (base.includes('creds') || base.includes('credentials')) return true;
  if (base.endsWith('.sh') && base.includes('key')) return true;
  if (base.endsWith('.json') && (base.includes('token') || base.includes('accounts'))) return true;
  if (base.includes('.bak') || base.includes('.backup.')) return true;
  const middle = segments.slice(0, -1);
  return middle.some((s) => s.toLowerCase() === 'sessions');
}

function reasonOf(code: FsErrorCode): string {
  switch (code) {
    case 'ENOENT':
      return '파일이나 디렉터리가 없음';
    case 'EACCES':
      return '읽기 권한이 없음';
    case 'ELOOP':
      return 'symlink 루프';
    case 'ENOTDIR':
      return '경로 중간에 디렉터리가 아닌 항목이 있음';
    case 'TOO_LARGE':
      return '파일이 크기 상한을 초과함';
    case 'DENIED':
      return '읽기가 금지된 경로';
    default:
      return '알 수 없는 오류';
  }
}

/** Node 오류 코드를 안전한 코드로 사상한다. 예외 메시지는 버린다. */
function codeOf(e: unknown): FsErrorCode {
  const c = (e as NodeJS.ErrnoException | undefined)?.code;
  if (c === 'ENOENT' || c === 'EACCES' || c === 'ELOOP' || c === 'ENOTDIR') return c;
  return 'UNKNOWN';
}

function fail(code: FsErrorCode, path?: string, reason?: string): { ok: false; error: FsError } {
  return { ok: false, error: { reason: reason ?? reasonOf(code), code, path } };
}

function failWith(e: unknown, path: string): { ok: false; error: FsError } {
  return fail(codeOf(e), path);
}

function toStat(st: { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean; size: number }): FsStat {
  return { isFile: st.isFile(), isDirectory: st.isDirectory(), isSymlink: st.isSymbolicLink(), size: st.size };
}

/** safe-fs 인스턴스를 만든다. opts.maxBytes로 기본 상한을 바꿀 수 있다. */
export function createSafeFs(opts?: { maxBytes?: number }): SafeFs {
  const defaultMaxBytes = opts?.maxBytes ?? DEFAULT_MAX_BYTES;
  const access: string[] = [];

  const safeFs: SafeFs = {
    get accessLog(): readonly string[] {
      return access;
    },

    async lstat(p: string): Promise<FsStat | null> {
      try {
        return toStat(await nodeLstat(p));
      } catch {
        return null;
      }
    },

    async readText(p: string, o?: { maxBytes?: number }): Promise<Res<string>> {
      const maxBytes = o?.maxBytes ?? defaultMaxBytes;
      if (isDenied(p)) return fail('DENIED', p);
      // stat(링크 따라감)이 정규 파일이어야 읽는다. FIFO·디렉터리·장치는
      // 열지 않는다(리뷰 M1). 크기 검사도 정규 파일 전제다.
      try {
        const st = await nodeStat(p);
        if (!st.isFile()) return fail('UNKNOWN', p, '일반 파일이 아닙니다');
        if (st.size > maxBytes) return fail('TOO_LARGE', p);
      } catch (e) {
        return failWith(e, p);
      }
      // 링크를 타고 가면 거부 대상 파일에 닿는 경우도 막는다(2차 방어 보강).
      try {
        const real = await nodeRealpath(p);
        if (isDenied(real)) return fail('DENIED', real);
      } catch {
        // 대상을 못 찾으면 아래 readFile에서 같은 코드의 오류가 난다.
      }
      try {
        const text = await nodeReadFile(p, 'utf8');
        access.push(p);
        return { ok: true, value: text };
      } catch (e) {
        return failWith(e, p);
      }
    },

    async readDir(p: string): Promise<Res<DirEntry[]>> {
      if (isDenied(p)) return fail('DENIED', p);
      try {
        const entries = await nodeReaddir(p, { withFileTypes: true });
        return {
          ok: true,
          value: entries.map((d) => ({
            name: d.name,
            isFile: d.isFile(),
            isDirectory: d.isDirectory(),
            isSymlink: d.isSymbolicLink(),
          })),
        };
      } catch (e) {
        return failWith(e, p);
      }
    },

    async resolveLink(p: string): Promise<LinkInfo> {
      try {
        const st = await nodeLstat(p);
        if (!st.isSymbolicLink()) return { isSymlink: false, broken: false, loop: false };
      } catch {
        return { isSymlink: false, broken: true, loop: false };
      }
      let raw: string | undefined;
      try {
        raw = await nodeReadlink(p);
      } catch {
        // raw를 못 읽어도 realpath 해석은 시도한다.
      }
      try {
        const real = await nodeRealpath(p);
        return { isSymlink: true, raw, realPath: real, broken: false, loop: false };
      } catch (e) {
        if (codeOf(e) === 'ELOOP') return { isSymlink: true, raw, broken: false, loop: true };
        return { isSymlink: true, raw, broken: true, loop: false };
      }
    },

    // 경로 해석은 core/safe-fs-realpath.ts가 담당한다(150줄 규칙 분리).
    realpath: realpathOrNull,
  };

  return safeFs;
}
