/**
 * 카드 소속 계산(리뷰 A-1). toFlow·filter가 함께 쓰는 순수 함수다.
 *
 * - 그룹 노드(Tool·Orchestrator·SharedStore)는 자신이 owner다.
 * - 그룹 노드에서 `contains` 엣지를 BFS로 따라 닿은 모든 노드에게 소속을
 *   부여한다. 엣지 순서에 무관하다: 자식 엣지(plugin→skill)가 부모
 *   엣지(tool→plugin)보다 먼저 와도 하위 블록이 카드에 속한다.
 * - 노드는 오직 한 번만 방문한다(먼저 닿은 그룹, 노드 순서가 우선).
 *   contains에 순환이 있어도 끝난다.
 */
import type { AnyNode, Edge, NodeKind } from '@ai-env/schema';

/** 상위 카드(그룹) 노드 종류. */
export const GROUP_KINDS: readonly NodeKind[] = ['tool', 'orchestrator', 'shared-store'];

/** 노드 id → 소유 그룹(id) 매핑. 그룹 노드에는 자기 자신이 들어 있다. */
export function buildOwnership(nodes: readonly AnyNode[], edges: readonly Edge[]): Map<string, string> {
  const ownerOf = new Map<string, string>();
  const childrenOf = new Map<string, string[]>();
  for (const e of edges) {
    if (e.kind !== 'contains') continue;
    const list = childrenOf.get(e.from) ?? [];
    list.push(e.to);
    childrenOf.set(e.from, list);
  }
  for (const n of nodes) {
    if (!GROUP_KINDS.includes(n.kind) || ownerOf.has(n.id)) continue;
    ownerOf.set(n.id, n.id);
    const queue: string[] = [n.id];
    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) break;
      for (const child of childrenOf.get(current) ?? []) {
        if (ownerOf.has(child)) continue;
        ownerOf.set(child, n.id);
        queue.push(child);
      }
    }
  }
  return ownerOf;
}
