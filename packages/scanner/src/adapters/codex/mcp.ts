/**
 * Codex MCP 선언(6단계).
 *
 * - config.toml의 `[mcp_servers.<name>]`(env는 인라인 또는 하위 테이블)과
 *   에이전트 toml의 에이전트 단위 `[mcp_servers.<name>]`을 RawMcpDecl로
 *   만들어 buildMcpDecl로 정규화한다.
 * - 근거 줄은 tomlHeaderLine으로 원문에서 best-effort로 찾고, 원문 텍스트는
 *   계산 후 버린다. env 값은 키 이름만 남긴다(buildMcpDecl).
 */
import type { OriginBadge, ScopeKind, ToolId } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { buildMcpDecl } from '../../core/mcp';
import { tomlHeaderLine } from './config';

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** MCP 선언의 원문. text는 줄 번호 계산용이며 계산 후 버려진다. */
export interface CodexMcpSource {
  /** `[mcp_servers]` 테이블의 파싱 결과. */
  value: unknown;
  /** 원문 텍스트(줄 번호 계산용). */
  text: string;
  /** 선언이 있는 파일 절대경로. */
  file: string;
  /** DisplayPath(`~/...`). */
  display: string;
}

/** contains 엣지 방향. 도구 또는 에이전트 노드 ID다. */
interface BuildOpts {
  owner: ToolId;
  scope: ScopeKind;
  badge: OriginBadge;
  /** 경유지(에이전트 단위 MCP는 에이전트 이름). */
  via?: string;
  /** `contains` 엣지의 from(도구·에이전트 노드 ID). */
  fromNodeId: string;
}

/**
 * `[mcp_servers.*]`를 순회해 McpServerNode를 만들고 `contains` 엣지를
 * 붙인다. 만든 개수를 돌려준다.
 */
export function buildCodexMcp(
  ctx: ScanContext,
  emitter: Emitter,
  source: CodexMcpSource,
  o: BuildOpts,
): number {
  if (!isRecord(source.value)) return 0;
  let count = 0;
  for (const [name, declValue] of Object.entries(source.value)) {
    if (!isRecord(declValue)) continue;
    const url = typeof declValue['url'] === 'string' && declValue['url'] !== '' ? declValue['url'] : undefined;
    const command = typeof declValue['command'] === 'string' && declValue['command'] !== '' ? declValue['command'] : undefined;
    const args = Array.isArray(declValue['args'])
      ? declValue['args'].filter((x): x is string => typeof x === 'string')
      : undefined;
    const enabled = typeof declValue['enabled'] === 'boolean' ? declValue['enabled'] : undefined;

    const node = buildMcpDecl(
      {
        owner: o.owner,
        scope: o.scope,
        badge: o.badge,
        ...(o.via !== undefined ? { via: o.via } : {}),
        name,
        file: source.file,
        keyPath: `mcp_servers.${name}`,
        line: tomlHeaderLine(source.text, `[mcp_servers.${name}]`),
        // url이 있으면 remote(http), 없으면 command 기준으로 stdio다.
        ...(url !== undefined ? { url, transportHint: 'http' } : {}),
        ...(command !== undefined ? { command } : {}),
        ...(args !== undefined ? { args } : {}),
        ...(isRecord(declValue['env']) ? { env: declValue['env'] } : {}),
        ...(enabled !== undefined ? { enabled } : {}),
      },
      ctx,
    );
    emitter.addNode(node);
    emitter.addEdge({
      kind: 'contains',
      from: o.fromNodeId,
      to: node.id,
      confidence: 'confirmed',
      evidence: [{ file: source.display }],
    });
    count += 1;
  }
  return count;
}
