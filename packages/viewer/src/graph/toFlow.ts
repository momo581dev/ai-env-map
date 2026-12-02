/**
 * ScanResult → 카드 보드 모델 변환(9b 단계, design.md 4·7절). 순수 함수다.
 *
 * - Tool·Orchestrator·SharedStore는 상위 카드(그룹), contains 항목은 카드 안
 *   블록이며 종류별 접힘 목록(개수 라벨)으로 표현한다.
 * - 카드 간 선은 linksTo·references·copiedFrom·hookedBy·invokes뿐이다.
 *   contains·providedBy는 선으로 그리지 않는다. 같은 도구 쌍은 하나로 합치고
 *   개수를 붙인다. confidence: confirmed=실선, possible·inferred=점선.
 * - Tier 3는 "감지됨 · skill N개" 접힌 카드, 미설치·오류 도구는 상태 배지.
 */
import type { Confidence, EdgeKind, NodeKind, Occurrence, OriginBadge, ScanResult, ToolNode, ToolStatus } from '@ai-env/schema';

const DRAWN_KINDS: readonly EdgeKind[] = ['linksTo', 'references', 'copiedFrom', 'hookedBy', 'invokes'];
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
const CONFIDENCE_RANK: Record<Confidence, number> = { inferred: 0, possible: 1, confirmed: 2 };
const GROUP_WIDTH = 260;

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
  originBadges: OriginBadge[];
  sections: { key: NodeKind; label: string; count: number }[];
  children: FlowChild[];
  size: { width: number; height: number };
};

/** 도구 쌍으로 합친 선 하나. confirmed가 아니면 점선이다. */
export type AggregatedEdge = {
  id: string;
  source: string;
  target: string;
  count: number;
  confidence: Confidence;
  dashed: boolean;
};

export type FlowModel = { groups: FlowGroup[]; edges: AggregatedEdge[]; blockCount: number };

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

/** 카드 간 선: 블록 끝점은 소유 카드로 바꾸고, 같은 쌍은 하나로 합친다. */
function aggregateEdges(result: ScanResult, ownerOf: Map<string, string>): AggregatedEdge[] {
  const merged = new Map<string, AggregatedEdge>();
  for (const e of result.edges) {
    if (!DRAWN_KINDS.includes(e.kind)) continue;
    const from = ownerOf.get(e.from);
    const to = ownerOf.get(e.to);
    if (from === undefined || to === undefined || from === to) continue;
    const [source, target] = from < to ? [from, to] : [to, from];
    const key = `${source}->${target}`;
    const prev = merged.get(key);
    if (prev === undefined) {
      merged.set(key, { id: `agg:${key}`, source, target, count: 1, confidence: e.confidence, dashed: e.confidence !== 'confirmed' });
    } else {
      prev.count += 1;
      if (CONFIDENCE_RANK[e.confidence] > CONFIDENCE_RANK[prev.confidence]) {
        prev.confidence = e.confidence;
        prev.dashed = e.confidence !== 'confirmed';
      }
    }
  }
  return [...merged.values()];
}

export function toFlow(result: ScanResult): FlowModel {
  const groups: FlowGroup[] = [];
  const ownerOf = new Map<string, string>();
  for (const n of result.nodes) {
    const meta = GROUP_META[n.kind];
    if (meta === undefined) continue;
    ownerOf.set(n.id, n.id);
    if (n.kind === 'tool') groups.push(toolGroup(n));
    else {
      groups.push({ id: n.id, groupKind: meta.groupKind, name: n.name, subtitle: meta.subtitle, originBadges: distinctBadges(n.occurrences), sections: [], children: [], size: { width: GROUP_WIDTH, height: 84 } });
    }
  }
  // contains로 카드 소속을 정한다. 플러그인·서브에이전트 안 항목은 상위 도구 카드 귀속.
  for (const e of result.edges) {
    if (e.kind !== 'contains') continue;
    const parent = ownerOf.get(e.from);
    if (parent !== undefined && !ownerOf.has(e.to)) ownerOf.set(e.to, parent);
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
    if (g.collapsedLabel !== undefined) continue;
    const children = childrenOf.get(g.id) ?? [];
    g.children = children;
    g.sections = SECTIONS
      .map(([key, label]) => ({ key, label, count: children.filter((c) => c.kind === key).length }))
      .filter((s) => s.count > 0);
    g.size = { width: GROUP_WIDTH, height: estimateHeight(g) };
  }
  return { groups, edges: aggregateEdges(result, ownerOf), blockCount };
}
