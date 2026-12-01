/**
 * Claude Code 플러그인 설치 목록·스코프 선택.
 * installed_plugins.json의 알려진 필드만 화이트리스트로 읽는다.
 * 활성화(enabledPlugins)·마켓플레이스 읽기는 plugin-settings.ts가 담당한다.
 */
import { join } from 'node:path';
import type { ScanError } from '@ai-env/schema';
import type { ScanScope } from '../../adapter';
import type { ScanContext } from '../../context';
import { toScanErrorCode } from '../../core/errors';
import { parseJsonc } from '../../core/parsers';
import { toDisplay } from '../../core/paths';

const ADAPTER_ID = 'claude-code';

/** installed_plugins.json 항목 하나. 알려진 필드만 남긴다. */
export interface InstalledEntry {
  key: string;
  name: string;
  market?: string;
  /** 'user' | 'local' | 'project'가 일반적이고, 그 외 값은 원문을 유지한다. */
  scope: string;
  projectPath?: string;
  installPath?: string;
  version?: string;
}

/** readInstalled 결과. 파서 오류는 {code, line?, column?}만 남긴다. */
export interface InstalledResult {
  entries: InstalledEntry[];
  errors: ScanError[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

function pushErr(out: InstalledResult, display: string, code: ScanError['code'], reason: string, line?: number, column?: number): void {
  out.errors.push({ adapter: ADAPTER_ID, path: display, code, reason, ...(line !== undefined ? { line } : {}), ...(column !== undefined ? { column } : {}) });
}

/** plugins 항목 값을 InstalledEntry로 투영한다. key가 `name@market` 형태면 보조로 분해한다. */
function asEntry(key: string, v: unknown): InstalledEntry | undefined {
  if (!isRecord(v)) return undefined;
  const at = key.indexOf('@');
  const name = asString(v['name']) ?? (at > 0 ? key.slice(0, at) : key);
  const market = asString(v['marketplace']) ?? asString(v['market']) ?? (at > 0 ? key.slice(at + 1) : undefined);
  return {
    key,
    name,
    ...(market !== undefined ? { market } : {}),
    scope: asString(v['scope']) ?? 'user',
    projectPath: asString(v['projectPath']),
    installPath: asString(v['installPath']),
    version: asString(v['version']),
  };
}

/**
 * ~/.claude/plugins/installed_plugins.json을 읽는다.
 * 파일이 없으면 빈 배열이고, version이 2가 아니어도 알려진 필드만 시도한다.
 */
export async function readInstalled(ctx: ScanContext): Promise<InstalledResult> {
  const out: InstalledResult = { entries: [], errors: [] };
  const abs = join(ctx.home, '.claude', 'plugins', 'installed_plugins.json');
  const display = toDisplay(abs, ctx);
  const res = await ctx.fs.readText(abs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      pushErr(out, display, toScanErrorCode(res.error.code), `플러그인 설치 목록을 읽지 못했습니다 (${res.error.reason})`);
    }
    return out;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    pushErr(out, display, 'PARSE', '플러그인 설치 목록을 해석하지 못했습니다', parsed.error.line, parsed.error.column);
    return out;
  }
  if (!isRecord(parsed.value)) return out;
  const plugins = parsed.value['plugins'];
  if (!isRecord(plugins)) return out;
  for (const [key, val] of Object.entries(plugins)) {
    // design.md 5절 형식은 스코프 항목의 배열이다. 평면 객체(항목 하나)도 허용한다.
    if (Array.isArray(val)) {
      for (const item of val) {
        const entry = asEntry(key, item);
        if (entry) out.entries.push(entry);
      }
      continue;
    }
    const entry = asEntry(key, val);
    if (entry) out.entries.push(entry);
  }
  return out;
}

/**
 * 디렉터리의 realpath. SafeFs 계층(resolveLink)을 통해서만 조회한다(리뷰 M7).
 * 심볼릭 링크면 realPath, 아니면 원 경로를 돌려준다. 실패하면 원문을 돌려준다.
 */
async function realDir(ctx: ScanContext, p: string): Promise<string> {
  const info = await ctx.fs.resolveLink(p);
  return info.isSymlink && info.realPath !== undefined ? info.realPath : p;
}

/** 스캔 범위에 맞는 항목만 고른다(D9). 전역=user, 프로젝트=local·project 중 projectPath 일치. */
export async function selectForScope(entries: InstalledEntry[], scope: ScanScope, ctx: ScanContext): Promise<InstalledEntry[]> {
  if (scope.kind === 'global') return entries.filter((e) => e.scope === 'user');
  const wanted = await realDir(ctx, scope.projectPath);
  const out: InstalledEntry[] = [];
  for (const e of entries) {
    if (e.scope !== 'local' && e.scope !== 'project') continue;
    if (e.projectPath === undefined) continue;
    if ((await realDir(ctx, e.projectPath)) === wanted) out.push(e);
  }
  return out;
}
