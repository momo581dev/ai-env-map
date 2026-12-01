/**
 * Tier 2 MCP 선언 원시값 투영(common.ts에서 분리, 150줄 규칙).
 *
 * - 화이트리스트 키 `{type?, command?, args?, url?, env?, headers?, disabled?}`
 *   만 뽑아 buildMcpDecl 입력으로 만든다(본문·비밀값 비저장).
 * - url 폴백(리뷰 H4): `url`이 없으면 `httpUrl`(transportHint 'http'),
 *   그다음 `serverUrl`을 url로 읽는다. Gemini·Cursor 등 도구마다 키 이름이
 *   달라도 같은 방식으로 원격 선언을 정규화하기 위해서다.
 */
import type { Evidence, ToolId } from '@ai-env/schema';

export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 비어 있지 않은 문자열 하나를 뽑는다. */
function nonEmpty(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** url 폴백 사슬: url → httpUrl('http' 힌트) → serverUrl. */
function pickUrl(decl: Record<string, unknown>): { url?: string; hint?: string } {
  const direct = nonEmpty(decl['url']);
  if (direct !== undefined) return { url: direct };
  const httpUrl = nonEmpty(decl['httpUrl']);
  if (httpUrl !== undefined) return { url: httpUrl, hint: 'http' };
  const serverUrl = nonEmpty(decl['serverUrl']);
  return serverUrl !== undefined ? { url: serverUrl } : {};
}

/** scanMcpJsonFile 옵션(선언 투영에 필요한 부분). */
export interface DeclFileOptions {
  owner: ToolId;
  file: string;
  rootKey: 'mcpServers' | 'servers';
}

/** 원시 선언 객체에서 화이트리스트 키만 buildMcpDecl 입력으로 뽑는다. */
export function toRawDecl(
  o: DeclFileOptions,
  name: string,
  decl: Record<string, unknown>,
  line: number | undefined,
) {
  const command = typeof decl.command === 'string' || (Array.isArray(decl.command) && decl.command.every((a) => typeof a === 'string'))
    ? (decl.command as string | string[])
    : undefined;
  const picked = pickUrl(decl);
  const typeHint = typeof decl.type === 'string' ? decl.type : undefined;
  return {
    owner: o.owner,
    scope: 'global' as const,
    badge: 'global' as const,
    name,
    file: o.file,
    keyPath: `${o.rootKey}.${name}`,
    ...(line !== undefined ? { line } : {}),
    ...(command !== undefined ? { command } : {}),
    ...(Array.isArray(decl.args) ? { args: decl.args.filter((a): a is string => typeof a === 'string') } : {}),
    ...(picked.url !== undefined ? { url: picked.url } : {}),
    ...(isRecord(decl.env) ? { env: decl.env } : {}),
    ...(isRecord(decl.headers) ? { headers: decl.headers } : {}),
    // 명시적 type이 이기고, httpUrl 폴백에만 'http' 힌트를 보태거나 읽는다.
    ...(typeHint !== undefined ? { transportHint: typeHint } : picked.hint !== undefined ? { transportHint: picked.hint } : {}),
    enabled: decl.disabled === true ? false : undefined,
  };
}

/** 근거 evidence. 줄을 알면 함께 남긴다. */
export function declEvidence(display: string, name: string, rootKey: string, line: number | undefined): Evidence {
  return { file: display, ...(line !== undefined ? { line } : {}), keyPath: `${rootKey}.${name}` };
}
