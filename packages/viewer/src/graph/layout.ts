/**
 * elkjs 자동 배치(9b 단계, design.md 7절). 비동기이며 결과는 노드 id → 위치다.
 * 레이아웃 실패 시 호출자가 gridFallback으로 격자 배치한다.
 */
import ELK from 'elkjs/lib/elk.bundled.js';

export type NodePosition = { x: number; y: number };

export type LayoutGroup = { id: string; size: { width: number; height: number } };

export type LayoutEdge = { source: string; target: string };

/** 그룹 카드와 합쳐진 선으로 계층 배치를 계산한다. */
export async function layoutGroups(
  groups: readonly LayoutGroup[],
  edges: readonly LayoutEdge[],
): Promise<Record<string, NodePosition>> {
  const elk = new ELK();
  const graph = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.spacing.nodeNode': '60',
      'elk.layered.spacing.nodeNodeBetweenLayers': '90',
    },
    children: groups.map((g) => ({ id: g.id, width: g.size.width, height: g.size.height })),
    edges: edges.map((e, i) => ({ id: `e${i}`, sources: [e.source], targets: [e.target] })),
  };
  const laid = await elk.layout(graph);
  const positions: Record<string, NodePosition> = {};
  for (const child of laid.children ?? []) {
    if (typeof child.x === 'number' && typeof child.y === 'number') {
      positions[child.id] = { x: child.x, y: child.y };
    }
  }
  return positions;
}

/** elk 실패 시 쓰는 격자 배치. 저장 위치가 없어도 보드가 동작하게 한다. */
export function gridFallback(groups: readonly LayoutGroup[]): Record<string, NodePosition> {
  const width = Math.max(...groups.map((g) => g.size.width), 260) + 60;
  const positions: Record<string, NodePosition> = {};
  groups.forEach((g, i) => {
    positions[g.id] = { x: (i % 4) * width, y: Math.floor(i / 4) * 240 };
  });
  return positions;
}
