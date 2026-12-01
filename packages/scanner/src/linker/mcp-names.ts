/**
 * MCP 이름 충돌 경고(linker/mcp.ts에서 분리, 150줄 규칙).
 *
 * - 같은 이름(name 또는 aliases)이 서로 다른 지문의 정규 노드 2개 이상에
 *   있으면 mcp-name-conflict 경고를 남긴다.
 * - transport 'unknown' 선언은 지문이 선언마다 고유하므로 판정에서
 *   제외한다(리뷰 H4).
 */
import type { Evidence, McpServerNode } from '@ai-env/schema';
import { compareStrings, pushWarning, type LinkerState } from './state';

/** 같은 이름이 서로 다른 지문의 정규 노드 2개 이상에 있으면 경고를 남긴다. */
export function warnNameConflicts(state: LinkerState): void {
  const byName = new Map<string, McpServerNode[]>();
  for (const node of state.nodes.values()) {
    if (node.kind !== 'mcp-server') continue;
    if (node.transport === 'unknown') continue;
    for (const name of new Set([node.name, ...node.aliases])) {
      const list = byName.get(name) ?? [];
      list.push(node);
      byName.set(name, list);
    }
  }
  for (const [name, nodes] of [...byName.entries()].sort((a, b) => compareStrings(a[0], b[0]))) {
    const nodeIds = [...new Set(nodes.map((n) => n.id))].sort(compareStrings);
    if (nodeIds.length < 2) continue;
    const evidence: Evidence[] = [];
    for (const id of nodeIds) {
      const first = state.nodes.get(id)?.occurrences[0]?.evidence[0];
      if (first) evidence.push(first);
    }
    pushWarning(state, {
      kind: 'mcp-name-conflict',
      severity: 'warning',
      message: `MCP 이름 '${name}'이 서로 다른 실행 설정으로 정의되어 있습니다`,
      nodeIds,
      evidence,
    });
  }
}
