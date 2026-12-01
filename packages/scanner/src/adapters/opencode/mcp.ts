/**
 * opencode MCP 선언(5단계).
 *
 * `mcp.<name>`:
 * - local `{type:'local', command:string[], environment?, enabled?, timeout?}`
 *   → command 배열·environment(키 이름만)로 buildMcpDecl.
 * - remote `{type:'remote', url, headers?, enabled?}` → url·headers.
 * `{env:VAR}`, `{file:...}` 같은 치환 문법 값은 그대로 저장하지 않고
 * buildMcpDecl의 정제 규칙(sanitizeUrl/sanitizeArgs)만 적용된다.
 */
import type { OriginBadge, ScopeKind } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { buildMcpDecl } from '../../core/mcp';
import { toolNodeId } from '../../core/ids';
import { jsoncLineOf } from '../../core/parsers';
import type { ConfigSource } from './config';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** command 원시값(문자열 또는 문자열 배열)을 뽑는다. */
function extractCommand(v: unknown): string | string[] | undefined {
  if (typeof v === 'string' && v !== '') return v;
  if (Array.isArray(v)) {
    const arr = v.filter((x): x is string => typeof x === 'string');
    return arr.length > 0 ? arr : undefined;
  }
  return undefined;
}

/**
 * `mcp` 객체로부터 McpServerNode를 만든다. tool → mcp `contains`.
 * 만든 노드 개수를 돌려준다.
 */
export function buildMcpDecls(
  ctx: ScanContext,
  emitter: Emitter,
  mcpValue: unknown,
  origin: ConfigSource,
  scope: ScopeKind,
  badge: OriginBadge,
): number {
  if (!isRecord(mcpValue)) return 0;
  const fileDisplay = origin.display;
  let count = 0;
  for (const [name, declValue] of Object.entries(mcpValue)) {
    if (!isRecord(declValue)) continue;
    const type = asString(declValue['type']);
    const isLocal = type === 'local';
    const isRemote = type === 'remote';
    const line = jsoncLineOf(origin.text, ['mcp', name]);
    const enabled = typeof declValue['enabled'] === 'boolean' ? declValue['enabled'] : undefined;

    const node = buildMcpDecl(
      {
        owner: ADAPTER_ID,
        scope,
        badge,
        name,
        file: origin.file,
        keyPath: `mcp.${name}`,
        ...(line !== undefined ? { line } : {}),
        // opencode는 local/remote만 정의한다. sse 계열이 등장하면 힌트만 전달한다.
        ...(type === 'sse' ? { transportHint: 'sse' } : {}),
        ...(isLocal
          ? { command: extractCommand(declValue['command']), env: isRecord(declValue['environment']) ? declValue['environment'] : undefined }
          : {}),
        ...(isRemote
          ? { url: asString(declValue['url']), headers: isRecord(declValue['headers']) ? declValue['headers'] : undefined }
          : {}),
        ...(enabled !== undefined ? { enabled } : {}),
      },
      ctx,
    );
    emitter.addNode(node);
    emitter.addEdge({
      kind: 'contains',
      from: TOOL_NODE_ID,
      to: node.id,
      confidence: 'confirmed',
      evidence: [{ file: fileDisplay, keyPath: `mcp.${name}` }],
    });
    count += 1;
  }
  return count;
}
