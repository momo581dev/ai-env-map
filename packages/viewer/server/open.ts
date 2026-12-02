/**
 * POST /api/open 순수 로직(10단계, design.md 6절 파일 열기 규칙).
 *
 * - 허용 경로는 직전 /api/scan 응답에 등장한 경로뿐이다. 허용 집합 구축과
 *   요청 비교는 모두 `~` 확장 + path.resolve로 정규화한 절대경로 기준이다
 *   (리뷰 7). 상대경로(`../x` 등)는 집합에 넣지도, 요청으로 받지도 않는다.
 * - 스캐너가 읽기를 거부한 이름(basename 규칙, @ai-env/scanner isDenied)은
 *   허용 집합에 있어도 opener 직전에 다시 검사해 403으로 막는다(리뷰 3b,
 *   2차 방어). symlink가 거부 대상에 닿아도 realpath로 막는다.
 * - `~`는 홈 절대경로로 되돌린 뒤, 실행은 주입받은 opener가 한다.
 *   파일이면 인자 ['-t'], reveal 또는 디렉터리면 ['-R']다. 셸 문자열 없이
 *   인자 배열만 opener에 넘긴다. 실제 opener(api-plugin의 execFile)는
 *   이 파일에 없다.
 */
import { resolve as pathResolve } from 'node:path';
import { jsonError, jsonResponse, type ApiResponse } from './respond.ts';

/** /api/open에 필요한 주입 의존성. 실제 구현은 api-plugin이 만든다. */
export interface OpenDeps {
  /** 스캔 기준 홈 디렉터리(절대경로). `~` 복원에 쓴다. */
  home: string;
  /** 직전 스캔 결과에서 만든 허용 경로 집합(정규화 절대경로). 스캔 전이면 null. */
  allowedPaths: () => Set<string> | null;
  /** 절대경로가 디렉터리인지 판정한다. */
  isDirectory: (path: string) => Promise<boolean>;
  /** 스캐너 거부 목록 판정(@ai-env/scanner isDenied). 로드 전이면 true(거부). */
  isDenied: (path: string) => boolean;
  /** 경로 전체 해석(symlink 포함). 실패하면 null. 미주입 시 생략한다. */
  realpath?: (path: string) => Promise<string | null>;
  /** `open` 실행. args는 인자 배열이다. */
  opener: (args: string[]) => Promise<void>;
}

/** /api/open 본문. */
export interface OpenRequestBody {
  path: string;
  reveal?: boolean;
}

/** 본문 JSON을 검증한다. 형식이 틀리면 null(400). */
export function parseOpenBody(body: string | undefined): OpenRequestBody | null {
  if (body === undefined || body === '') return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const value = parsed as { path?: unknown; reveal?: unknown };
  if (typeof value.path !== 'string' || value.path === '') return null;
  if (value.reveal !== undefined && typeof value.reveal !== 'boolean') return null;
  return value.reveal === undefined ? { path: value.path } : { path: value.path, reveal: value.reveal };
}

/** DisplayPath의 `~`(또는 `~/...`)를 홈 절대경로로 되돌린다. */
export function expandTilde(displayPath: string, home: string): string {
  if (displayPath === '~') return home;
  if (displayPath.startsWith('~/')) return `${home}${displayPath.slice(1)}`;
  return displayPath;
}

/** 허용 경로가 담기는 키 이름. 이 키 밖의 문자열은 모으지 않는다. */
const PATH_KEYS: readonly string[] = ['path', 'realPath', 'linkTarget', 'file', 'roots', 'resolved'];
const MAX_DEPTH = 12;

/** 요청 경로로 받을 수 있는 형태인지: `~` DisplayPath 또는 `/` 절대경로. */
function isOpenRequestPath(value: unknown): value is string {
  return typeof value === 'string' && (value === '~' || value.startsWith('~/') || value.startsWith('/'));
}

/**
 * `~` 확장 후 절대경로로 정규화한다. 결과는 항상 `/`로 시작한다
 * (`open`이 `-`로 시작하는 인자를 옵션으로 오인하지 않게 한다).
 */
export function normalizeOpenPath(raw: string, home: string): string {
  return pathResolve(expandTilde(raw, home));
}

/**
 * 스캔 결과에서 /api/open 허용 경로 집합을 만든다(design.md 6절).
 * 경로가 담기는 키(상수 PATH_KEYS) 아래 `~` DisplayPath·절대경로만 모아
 * 정규화한 절대경로를 담는다. errors 배열 아래 경로는 스캐너가 읽기를
 * 실패했거나 거부한 대상이라 수집하지 않는다(리뷰 3a).
 */
export function extractAllowedPaths(result: unknown, home: string): Set<string> {
  const out = new Set<string>();
  const walk = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    for (const [key, v] of Object.entries(value)) {
      if (key === 'errors') continue;
      if (PATH_KEYS.includes(key)) {
        if (isOpenRequestPath(v)) out.add(normalizeOpenPath(v, home));
        else if (Array.isArray(v)) {
          for (const item of v) if (isOpenRequestPath(item)) out.add(normalizeOpenPath(item, home));
        }
      }
      walk(v, depth + 1);
    }
  };
  walk(result, 0);
  return out;
}

/** /api/open 처리. 절대 예외를 던지지 않는다. */
export async function handleOpen(body: string | undefined, deps: OpenDeps): Promise<ApiResponse> {
  const parsed = parseOpenBody(body);
  if (parsed === null) return jsonError(400, '본문은 {path: string, reveal?: boolean} JSON이어야 합니다');
  const allowed = deps.allowedPaths();
  if (allowed === null) return jsonError(409, '스캔을 먼저 실행해야 합니다');
  // 상대경로는 cwd에 따라 달라지므로 처음부터 거부한다(리뷰 7).
  if (!isOpenRequestPath(parsed.path)) return jsonError(403, '직전 스캔 결과에 등장하지 않은 경로는 열 수 없습니다');
  const abs = normalizeOpenPath(parsed.path, deps.home);
  if (!abs.startsWith('/') || !allowed.has(abs)) return jsonError(403, '직전 스캔 결과에 등장하지 않은 경로는 열 수 없습니다');
  // 스캐너 거부 목록 재검사(리뷰 3b). 원경로와 링크 대상 모두 본다.
  if (deps.isDenied(abs)) return jsonError(403, '열 수 없는 경로입니다');
  if (deps.realpath !== undefined) {
    const real = await deps.realpath(abs);
    if (real !== null && deps.isDenied(real)) return jsonError(403, '열 수 없는 경로입니다');
  }
  const isDir = await deps.isDirectory(abs);
  const args = parsed.reveal === true || isDir ? ['-R', abs] : ['-t', abs];
  try {
    await deps.opener(args);
    return jsonResponse(200, { ok: true });
  } catch {
    // 실패 원인 원문은 응답에 넣지 않는다.
    return jsonError(500, '파일 열기에 실패했습니다');
  }
}
