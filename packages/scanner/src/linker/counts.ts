/**
 * 링커 교차 판정 ⑥: ToolNode.counts 재계산(design.md 4절 "counts").
 *
 * - 어댑터가 대략적으로 쓴 counts를 실제 contains 엣지 기준으로 다시 센다.
 *   from = tool id인 contains 엣지로 직접 연결된 노드 종류를 센다.
 * - 플러그인을 통해 제공되는 항목(plugin → x contains)은 tool의 counts에
 *   넣지 않는다(from이 plugin id이므로 자연스럽게 세지지 않는다).
 * - 0인 키는 생략하고, Tier 3 ToolNode(`tool:tier3:`)는 어댑터가 넣은
 *   counts.skills를 유지한다(개수만 읽는 구조라 재계산 대상이 아님).
 */
import type { NodeKind, SectionKind } from '@ai-env/schema';
import type { LinkerState } from './state';

/** contains 대상 노드 종류 → 카드 섹션 매핑. */
const SECTION_BY_KIND: Partial<Record<NodeKind, SectionKind>> = {
  subagent: 'subagents',
  skill: 'skills',
  'mcp-server': 'mcp',
  plugin: 'plugins',
  'hook-group': 'hooks',
  instruction: 'instructions',
  'model-provider': 'models',
};

/** ToolNode.counts를 contains 엣지 기준으로 재계산한다. */
export function recountToolCounts(state: LinkerState): void {
  for (const node of state.nodes.values()) {
    if (node.kind !== 'tool' || node.id.startsWith('tool:tier3:')) continue;
    const counts: Partial<Record<SectionKind, number>> = {};
    for (const edge of state.edges.values()) {
      if (edge.kind !== 'contains' || edge.from !== node.id) continue;
      const target = state.nodes.get(edge.to);
      const section = target ? SECTION_BY_KIND[target.kind] : undefined;
      if (!section) continue;
      counts[section] = (counts[section] ?? 0) + 1;
    }
    node.counts = counts;
  }
}
