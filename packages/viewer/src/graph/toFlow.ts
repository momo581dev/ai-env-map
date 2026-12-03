/**
 * ScanResult → 카드 보드 모델 변환(9b 단계, design.md 4·7절). 순수 함수다.
 *
 * - Tool·Orchestrator·SharedStore는 상위 카드(그룹), contains 항목은 카드 안
 *   블록이며 종류별 접힘 목록(개수 라벨)으로 표현한다.
 * - 카드 간 선은 linksTo·references·copiedFrom·hookedBy·invokes·readsFrom이다.
 *   같은 카드 쌍은 하나로 합치고 개수를 붙인다(aggregateEdges, edges.ts).
 * - Tier 3는 "감지됨 · skill N개" 접힌 카드, 미설치·오류 도구는 상태 배지.
 * - 옵션 groupTier3Links(기본 켬)로 "공유 skill 링크만 있는 도구"를
 *   sharedStoreId별 묶음 카드 하나로 합친다(10단계 보강, tier3Bundle.ts).
 */
import type { NodeKind, Occurrence, OriginBadge, ScanResult, ToolNode, ToolStatus } from '@ai-env/schema';
import { aggregateEdges, type AggregatedEdge } from './edges';
import { buildOwnership } from './ownership';
import { collectTier3Bundles, type Tier3BundleInfo } from './tier3Bundle';

export type { AggregatedEdge };

/** 카드 안 블록 종류와 접힘 목록 표시 순서(라벨). */
const SECTIONS: readonly (readonly [NodeKind, string])[] = [
  ['subagent', 'Agents'], ['skill', 'Skills'], ['mcp-server', 'MCP'], ['plugin', 'Plugins'],
  ['hook-group', 'Hooks'], ['instruction', 'Instructions'], ['model-provider', 'Models'],
];
const GROUP_META: Partial<Record<NodeKind, { groupKind: 'tool' | 'orchestrator' | 'shared-store'; subtitle: string }>> = {
  tool: { groupKind: 'tool', subtitle: '' },
  orchestrator: { groupKind: 'orchestrator', subtitle: '오케스트레이터' },
  'shared-store': { groupKind: 'shared-store', subtitle: '공유 저장소' },
};
const BADGE_ORDER: readonly OriginBadge[] = ['global', 'project', 'project-local', 'plugin', 'shared'];
/** 그룹 카드 폭. 묶음 카드도 같은 폭을 쓴다. */
export const GROUP_WIDTH = 260;

export type FlowChild = {
  id: string;
  kind: NodeKind;
  name: string;
  originBadges: OriginBadge[];
  hasWarning: boolean;
};

/** 상위 카드(그룹). 블록은 children과 종류별 개수 sections로 접혀 있다. */
export type FlowGroup = {
  id: string;
  groupKind: 'tool' | 'orchestrator' | 'shared-store';
  name: string;
  subtitle?: string;
  status?: ToolStatus;
  /** Tier 3 접힌 카드 문구. 있으면 sections를 쓰지 않는다. */
  collapsedLabel?: string;
  /** 묶음 카드(Tier 3 공유 링크 도구)일 때 묶인 도구 목록. */
  bundleTools?: Tier3BundleInfo['tools'];
  originBadges: OriginBadge[];
  sections: { key: NodeKind; label: string; count: number }[];
  children: FlowChild[];
  size: { width: number; height: number };
};

export type FlowModel = { groups: FlowGroup[]; edges: AggregatedEdge[]; blockCount: number };

/** toFlow 옵션. groupTier3Links를 끄면 묶음 없이 개별 카드로 돌아간다. */
export type ToFlowOptions = { groupTier3Links?: boolean };

function distinctBadges(occurrences: Occurrence[]): OriginBadge[] {
  const set = new Set(occurrences.map((o) => o.badge));
  return BADGE_ORDER.filter((b) => set.has(b));
}

function toolGroup(n: ToolNode): FlowGroup {
  const base = { id: n.id, groupKind: 'tool' as const, name: n.name, subtitle: `Tier ${n.tier}`, status: n.status, originBadges: distinctBadges(n.occurrences) };
  if (n.tier === 3) {
    return { ...base, collapsedLabel: `감지됨 · skill ${n.counts.skills ?? 0}개`, sections: [], children: [], size: { width: GROUP_WIDTH, height: 96 } };
  }
  return { ...base, sections: [], children: [], size: { width: GROUP_WIDTH, height: 84 } };
}

function estimateHeight(g: FlowGroup): number {
  let height = 60;
  if (g.status !== undefined && g.status !== 'installed') height += 24;
  if (g.originBadges.length > 0) height += 26;
  return height + g.sections.length * 26;
}

/** 묶음 카드. 제목에 도구 수, 부제에 대상 저장소 이름을 쓴다. */
function bundleGroup(b: Tier3BundleInfo): FlowGroup {
  return {
    id: b.id,
    groupKind: 'tool',
    name: `공유 skill 링크만 있는 도구 ${b.tools.length}개`,
    subtitle: b.storeName,
    originBadges: [],
    sections: [],
    children: b.tools.map((t) => ({ id: t.id, kind: 'tool' as const, name: t.name, originBadges: [], hasWarning: false })),
    bundleTools: b.tools,
    size: { width: GROUP_WIDTH, height: 96 },
  };
}

export function toFlow(result: ScanResult, opts: ToFlowOptions = {}): FlowModel {
  const bundles = opts.groupTier3Links === false ? [] : collectTier3Bundles(result);
  const bundledToolIds = new Set(bundles.flatMap((b) => b.tools.map((t) => t.id)));
  const bundleIds = new Set(bundles.map((b) => b.id));
  const groups: FlowGroup[] = [];
  for (const n of result.nodes) {
    const meta = GROUP_META[n.kind];
    if (meta === undefined) continue;
    if (n.kind === 'tool') {
      // 묶인 도구는 개별 카드 대신 묶음 카드로 나타낸다.
      if (bundledToolIds.has(n.id)) continue;
      groups.push(toolGroup(n));
    } else {
      groups.push({ id: n.id, groupKind: meta.groupKind, name: n.name, subtitle: meta.subtitle, originBadges: distinctBadges(n.occurrences), sections: [], children: [], size: { width: GROUP_WIDTH, height: 84 } });
    }
  }
  for (const b of bundles) groups.push(bundleGroup(b));
  // contains를 그룹 노드에서 BFS로 따라 카드 소속을 정한다(엣지 순서 무관).
  // 플러그인·서브에이전트 안 항목은 상위 도구 카드 귀속.
  const ownerOf = buildOwnership(result.nodes, result.edges);
  // 묶음 카드와 묶인 도구의 소유를 묶음 카드로 바꿔, 도구 → 공유 저장소 선이
  // 묶음 카드 → 공유 저장소 한 선으로 합쳐지게 한다(개수 라벨 = 도구 수).
  for (const b of bundles) {
    ownerOf.set(b.id, b.id);
    for (const t of b.tools) ownerOf.set(t.id, b.id);
  }
  const childrenOf = new Map<string, FlowChild[]>();
  let blockCount = 0;
  for (const n of result.nodes) {
    if (!SECTIONS.some(([kind]) => kind === n.kind)) continue;
    const owner = ownerOf.get(n.id);
    if (owner === undefined) continue;
    const list = childrenOf.get(owner) ?? [];
    list.push({ id: n.id, kind: n.kind, name: n.name, originBadges: distinctBadges(n.occurrences), hasWarning: n.warningIds.length > 0 });
    childrenOf.set(owner, list);
    blockCount += 1;
  }
  for (const g of groups) {
    if (g.collapsedLabel !== undefined || bundleIds.has(g.id)) continue;
    const children = childrenOf.get(g.id) ?? [];
    g.children = children;
    g.sections = SECTIONS
      .map(([key, label]) => ({ key, label, count: children.filter((c) => c.kind === key).length }))
      .filter((s) => s.count > 0);
    g.size = { width: GROUP_WIDTH, height: estimateHeight(g) };
  }
  return { groups, edges: aggregateEdges(result, ownerOf), blockCount };
}
