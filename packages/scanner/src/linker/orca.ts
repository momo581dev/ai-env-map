/**
 * 링커 교차 판정 ④: Orca 관계 정리(design.md 5절 "Orca 흔적 추론").
 *
 * - `orch:orca` 노드가 없으면 `→ orch:orca` 엣지를 모두 제거한다(일반 dangling
 *   제거와 별개로 명시적으로 처리).
 * - `hookedBy` 엣지를 from에서 귀속 도구로 묶는다(from이 `tool:<id>`면 그 id,
 *   `hook:<tool>:...`이면 그 tool). 같은 도구의 confirmed 엣지가 있으면 그 도구의
 *   tool → orca possible/inferred 엣지를 제거한다(확정이 가능을 대신한다).
 * - 남은 possible 엣지의 from ToolNode가 installed가 아니면 제거한다.
 */
import type { LinkerState } from './state';

/** 오케스트레이터 카드 ID. */
const ORCH_ID = 'orch:orca';

/** from 노드 ID에서 귀속 도구를 뽑는다(없으면 undefined). */
function attributeTool(from: string): string | undefined {
  if (from.startsWith('tool:')) return from.slice('tool:'.length) || undefined;
  if (from.startsWith('hook:')) return from.split(':')[1] || undefined;
  return undefined;
}

/** Orca 관계 엣지만 모은다. */
function orcaEdges(state: LinkerState): { id: string; from: string; confidence: 'confirmed' | 'possible' | 'inferred' }[] {
  const out: { id: string; from: string; confidence: 'confirmed' | 'possible' | 'inferred' }[] = [];
  for (const [id, edge] of state.edges) {
    if (edge.kind === 'hookedBy' && edge.to === ORCH_ID) {
      out.push({ id, from: edge.from, confidence: edge.confidence });
    }
  }
  return out;
}

/** Orca 관계 정리. orch 노드 부재·확정 우선·미설치 가능 엣지 제거를 수행한다. */
export function cleanupOrcaRelations(state: LinkerState): void {
  if (!state.nodes.has(ORCH_ID)) {
    for (const [id, edge] of state.edges) {
      if (edge.to === ORCH_ID) state.edges.delete(id);
    }
    return;
  }

  // 같은 도구로 귀속되는 confirmed가 있는 도구 집합
  const confirmedTools = new Set<string>();
  for (const e of orcaEdges(state)) {
    if (e.confidence !== 'confirmed') continue;
    const tool = attributeTool(e.from);
    if (tool) confirmedTools.add(tool);
  }

  // 확정 도구의 tool → orca possible/inferred 제거
  for (const e of orcaEdges(state)) {
    if (e.confidence === 'confirmed') continue;
    const tool = attributeTool(e.from);
    if (tool && e.from === `tool:${tool}` && confirmedTools.has(tool)) state.edges.delete(e.id);
  }

  // 남은 possible: from ToolNode가 installed가 아니면 제거
  for (const e of orcaEdges(state)) {
    if (e.confidence !== 'possible' || !e.from.startsWith('tool:')) continue;
    const tool = state.nodes.get(e.from);
    if (tool?.kind !== 'tool' || tool.status !== 'installed') state.edges.delete(e.id);
  }
}
