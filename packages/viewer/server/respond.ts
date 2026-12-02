/**
 * API 응답 헬퍼. handler.ts와 open.ts가 공유해 순환 import를 피한다.
 * 모든 응답에 Cache-Control: no-store를 붙인다(design.md 6절).
 */

/** 순수 핸들러의 응답. 미들웨어가 그대로 쓴다. */
export interface ApiResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' } as const;

export function jsonResponse(status: number, body: unknown, extraHeaders: Record<string, string> = {}): ApiResponse {
  return {
    status,
    headers: { ...JSON_HEADERS, 'cache-control': 'no-store', ...extraHeaders },
    body: JSON.stringify(body),
  };
}

export function jsonError(status: number, message: string): ApiResponse {
  return jsonResponse(status, { error: message });
}
