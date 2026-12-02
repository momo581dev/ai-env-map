/**
 * /api/scan·/api/open 핸들러의 순수 로직(design.md 6절 dev 서버 규칙).
 *
 * - Vite와 분리된 순수 함수: 요청 정보(ApiRequest) → 응답(ApiResponse).
 * - scan 함수·home·port·isDirectory·open 의존성은 주입받는다(테스트용).
 * - Host는 `127.0.0.1:<port>`·`localhost:<port>`만, Origin은 같은 출처만
 *   허용한다. 그 외 403.
 * - /api/scan: GET만(그 외 405). project는 존재하는 디렉터리여야 한다.
 *   `/` 절대경로 또는 `~`·`~/…`(deps.home 확장)만 허용(그 외 400),
 *   `~user`는 지원하지 않는다. 응답은 스캔 결과 JSON.
 * - /api/open: POST+application/json만 받는다(그 외 405·415). 검증·실행
 *   로직은 server/open.ts의 handleOpen이 담당한다. open 의존성이 없는
 *   환경(테스트 등)에서는 501.
 * - 모든 응답에 Cache-Control: no-store를 붙인다.
 */
import { isAbsolute } from 'node:path';
import { handleOpen, normalizeOpenPath, type OpenDeps } from './open.ts';
import { jsonError, jsonResponse, type ApiResponse } from './respond.ts';

/** 미들웨어가 추출한 요청 정보. */
export interface ApiRequest {
  /** HTTP 메서드(대소문자 무시하고 대문자로 정규화한다). */
  method: string;
  /** 요청 URL(pathname + query). */
  url: string;
  /** Host 헤더 원값. */
  host?: string;
  /** Origin 헤더 원값. 없으면 undefined. */
  origin?: string;
  /** Content-Type 헤더 원값. 없으면 undefined. */
  contentType?: string;
  /** POST 본문 원문. /api/open에서만 쓴다. */
  body?: string;
}

/** 주입 의존성. 실제 값은 api-plugin이 만든다. */
export interface ApiDeps {
  /** 스캔 기준 홈 디렉터리(절대경로). */
  home: string;
  /** dev 서버가 듣는 포트(strictPort 고정). Host·Origin 검증 기준. */
  port: number;
  /** project 경로가 존재하는 디렉터리인지 검사. */
  isDirectory: (path: string) => Promise<boolean>;
  /** 스캔 실행. 실제로는 @ai-env/scanner의 runScan. */
  scan: (args: { home: string; project?: string }) => Promise<unknown>;
  /** /api/open 의존성. 없으면 501(테스트 환경). */
  open?: OpenDeps;
}

/** Host가 `127.0.0.1:<port>` 또는 `localhost:<port>`인지. */
export function isAllowedHost(host: string | undefined, port: number): boolean {
  if (host === undefined) return false;
  return host === `127.0.0.1:${port}` || host === `localhost:${port}`;
}

/** Origin이 같은 출처(http + 허용 host)인지. Origin이 없으면 통과. */
export function isAllowedOrigin(origin: string | undefined, port: number): boolean {
  if (origin === undefined) return true;
  return origin === `http://127.0.0.1:${port}` || origin === `http://localhost:${port}`;
}

function firstHeader(value: string | undefined): string {
  return value?.split(';')[0]?.trim().toLowerCase() ?? '';
}

/** /api/scan 처리. project 쿼리 검증과 스캔 실행. */
async function handleScan(method: string, project: string | null, deps: ApiDeps): Promise<ApiResponse> {
  if (method !== 'GET') return jsonError(405, 'GET만 허용됩니다');
  let projectPath: string | undefined;
  if (project !== null && project !== '') {
    // `/` 절대경로 또는 `~`·`~/…`(deps.home으로 확장)만 허용한다.
    // `~user`(다른 사용자 홈)는 isAbsolute도 아니고 `~`·`~/`도 아니므로 400.
    if (!isAbsolute(project) && project !== '~' && !project.startsWith('~/')) {
      return jsonError(400, 'project는 절대경로(/…) 또는 ~/… 경로여야 합니다');
    }
    // `~` 확장 + path.resolve 정규화(open.ts의 공통 함수 재사용).
    const abs = normalizeOpenPath(project, deps.home);
    if (!(await deps.isDirectory(abs))) {
      return jsonError(400, 'project는 존재하는 디렉터리여야 합니다');
    }
    projectPath = abs;
  }
  try {
    const result = await deps.scan({ home: deps.home, project: projectPath });
    return jsonResponse(200, result);
  } catch {
    // 스캔 실패: 원인 메시지 원문은 응답에 넣지 않는다(design.md 6절 방침).
    return jsonError(500, '스캔에 실패했습니다');
  }
}

/**
 * API 요청 하나를 응답으로 바꾼다. 절대 예외를 던지지 않는다.
 * url은 `new URL(url, 'http://local')`로 파싱할 수 있어야 한다.
 */
export async function handleApi(req: ApiRequest, deps: ApiDeps): Promise<ApiResponse> {
  if (!isAllowedHost(req.host, deps.port)) return jsonError(403, '허용되지 않은 Host입니다');
  if (!isAllowedOrigin(req.origin, deps.port)) return jsonError(403, '허용되지 않은 Origin입니다');
  const parsed = new URL(req.url, `http://127.0.0.1:${deps.port}`);
  const method = req.method.toUpperCase();
  if (parsed.pathname === '/api/scan') {
    return handleScan(method, parsed.searchParams.get('project'), deps);
  }
  if (parsed.pathname === '/api/open') {
    if (method !== 'POST') return jsonError(405, 'POST만 허용됩니다');
    if (firstHeader(req.contentType) !== 'application/json') {
      return jsonError(415, 'application/json만 허용됩니다');
    }
    if (deps.open === undefined) return jsonError(501, '아직 구현되지 않은 기능입니다');
    return handleOpen(req.body, deps.open);
  }
  return jsonError(404, '알 수 없는 경로입니다');
}
