/**
 * POST /api/open 순수 로직(10단계, design.md 6절 파일 열기 규칙).
 *
 * - 허용 경로는 직전 /api/scan 응답에 등장한 DisplayPath(`~/`)뿐이다.
 * - `~`는 홈 절대경로로 되돌린 뒤, 실행은 주입받은 opener가 한다.
 *   파일이면 인자 ['-t'], reveal 또는 디렉터리면 ['-R']다. 셸 문자열 없이
 *   인자 배열만 opener에 넘긴다. 실제 opener(api-plugin의 execFile)는
 *   이 파일에 없다.
 */
import { jsonError, jsonResponse, type ApiResponse } from './respond';

/** /api/open에 필요한 주입 의존성. 실제 구현은 api-plugin이 만든다. */
export interface OpenDeps {
  /** 스캔 기준 홈 디렉터리(절대경로). `~` 복원에 쓴다. */
  home: string;
  /** 직전 스캔 결과에서 만든 허용 경로 집합. 스캔 전이면 null을 돌려준다. */
  allowedPaths: () => Set<string> | null;
  /** 절대경로가 디렉터리인지 판정한다. */
  isDirectory: (path: string) => Promise<boolean>;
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

/** DisplayPath 형태(`~` 또는 `~/...`) 문자열인지. */
function isDisplayPath(value: unknown): value is string {
  return typeof value === 'string' && (value === '~' || value.startsWith('~/'));
}

/**
 * 스캔 결과에서 /api/open 허용 경로 집합을 만든다(design.md 6절).
 * 경로가 담기는 키(상수 PATH_KEYS) 아래 DisplayPath 문자열만 모은다.
 * 스캔 출력은 홈이 `~`로 치환되어 있으므로 절대경로는 대상이 아니다.
 */
export function extractAllowedPaths(result: unknown): Set<string> {
  const out = new Set<string>();
  const walk = (value: unknown, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    if (Array.isArray(value)) {
      for (const item of value) walk(item, depth + 1);
      return;
    }
    if (typeof value !== 'object' || value === null) return;
    for (const [key, v] of Object.entries(value)) {
      if (PATH_KEYS.includes(key)) {
        if (isDisplayPath(v)) out.add(v);
        else if (Array.isArray(v)) {
          for (const item of v) if (isDisplayPath(item)) out.add(item);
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
  if (!allowed.has(parsed.path)) return jsonError(403, '직전 스캔 결과에 등장하지 않은 경로는 열 수 없습니다');
  const abs = expandTilde(parsed.path, deps.home);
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
