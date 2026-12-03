/**
 * 스캔 결과 필터(10단계, design.md 7절). toFlow 입력 전에 적용하는 순수 함수다.
 *
 * - query: 이름 부분 일치(대소문자 무시).
 * - kinds: 노드 종류 제한. 빈 배열이면 제한 없음.
 * - tools: 도구 제한(노드를 소유한 도구 기준). 빈 배열이면 제한 없음.
 * - warningsOnly: 경고가 있는 노드만.
 * - tools 필터가 있을 때만 읽기 범위를 넓힌다: kind가 'readsFrom'이고 from이
 *   keep에 남은 tool 노드인 엣지의 to(대상 저장소·도구 카드)를 keep에 추가해
 *   기본 탐색 대상 카드가 사라져 선이 끊기지 않게 한다. query·kinds·
 *   warningsOnly만 있을 때는 넓히지 않는다.
 * 블록이 남으면 소유 그룹 카드도 함께 남기고, 남은 노드끼리의 엣지만 유지한다.
 * 경고는 남은 노드가 언급되면 유지한다. errors와 stats는 전체 기준으로 둔다.
 */
import type { AnyNode, Edge, NodeKind, ScanResult, ToolId } from '@ai-env/schema';
import { toolLabel } from './labels';
import { buildOwnership, GROUP_KINDS } from './ownership';

export interface NodeFilter {
  query?: string;
  kinds?: readonly NodeKind[];
  tools?: readonly ToolId[];
  warningsOnly?: boolean;
}

export type ToolChoice = { tool: ToolId; label: string; count: number };

/** 노드를 소유한 도구들(스캔 필드 기준). */
export function toolsOf(node: AnyNode): ToolId[] {
  if (node.kind === 'tool') return [node.toolId];
  if (node.kind === 'orchestrator') return ['orca'];
  if (node.kind === 'shared-store') return ['shared'];
  if (
    node.kind === 'subagent' ||
    node.kind === 'plugin' ||
    node.kind === 'hook-group' ||
    node.kind === 'model-provider'
  ) {
    return [node.owner];
  }
  return node.occurrences.map((o) => o.tool);
}

/** 노드가 한 개라도 있으면 그 노드들의 도구를 모은다(등장 순서 유지). */
export function toolChoices(result: ScanResult): ToolChoice[] {
  const count = new Map<ToolId, number>();
  for (const n of result.nodes) {
    for (const t of toolsOf(n)) count.set(t, (count.get(t) ?? 0) + 1);
  }
  return [...count.entries()].map(([tool, c]) => ({ tool, label: toolLabel(tool), count: c }));
}

function matches(n: AnyNode, f: NodeFilter): boolean {
  if (f.query !== undefined && f.query !== '' && !n.name.toLowerCase().includes(f.query.toLowerCase())) {
    return false;
  }
  if (f.kinds !== undefined && f.kinds.length > 0 && !f.kinds.includes(n.kind)) return false;
  if (f.warningsOnly === true && n.warningIds.length === 0) return false;
  if (f.tools !== undefined && f.tools.length > 0) {
    const set = new Set(f.tools);
    if (!toolsOf(n).some((t) => set.has(t))) return false;
  }
  return true;
}

/**
 * contains 기준 노드 → 소유 그룹 id 매핑. toFlow과 같은 규칙이다:
 * 그룹(tool·orchestrator·shared-store)은 자기가 owner이고, contains를
 * BFS로 따라 닿은 하위 항목도 그 owner에게 귀속된다(엣지 순서 무관).
 */
export function groupOwnerOf(nodes: readonly AnyNode[], edges: readonly Edge[]): Map<string, string> {
  return buildOwnership(nodes, edges);
}

/**
 * 필터를 적용한 ScanResult를 만든다. 원본은 변하지 않는다.
 * 블록이 통과하면 소유 그룹을, 그룹이 통과하면 그 자체를 남긴다.
 */
export function filterScanResult(result: ScanResult, filter: NodeFilter): ScanResult {
  const ownerOf = groupOwnerOf(result.nodes, result.edges);
  const keep = new Set<string>();
  for (const n of result.nodes) {
    if (!matches(n, filter)) continue;
    keep.add(n.id);
    if (!GROUP_KINDS.includes(n.kind)) {
      const owner = ownerOf.get(n.id);
      if (owner !== undefined) keep.add(owner);
    }
  }
  // tools 필터 기준이면 기본 탐색(readsFrom) 대상 카드까지 함께 남긴다.
  if (filter.tools !== undefined && filter.tools.length > 0) {
    const kindOf = new Map(result.nodes.map((n) => [n.id, n.kind] as const));
    for (const e of result.edges) {
      if (e.kind !== 'readsFrom' || kindOf.get(e.from) !== 'tool') continue;
      if (!keep.has(e.from)) continue;
      keep.add(e.to);
    }
  }
  const nodes = result.nodes.filter((n) => keep.has(n.id));
  const edges = result.edges.filter((e) => keep.has(e.from) && keep.has(e.to));
  const warnings = result.warnings.filter((w) => w.nodeIds.some((id) => keep.has(id)));
  return { ...result, nodes, edges, warnings };
}
