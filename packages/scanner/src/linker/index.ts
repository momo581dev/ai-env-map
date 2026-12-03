/**
 * 링커: 어댑터 출력들을 하나로 합친다.
 *
 * - 같은 id 노드는 occurrences를 합치고 중복을 제거한다. 나머지 필드는
 *   먼저 들어온 값을 유지하되, 기존 노드에 없던 선택 필드는 새 노드 값으로
 *   채운다(리뷰 M4, emitter와 같은 판정을 재사용한다). 판정 기준은
 *   emitter(core/emitter.ts)의 것을 그대로 재사용한다(occurrenceKey,
 *   edgeId, warningId).
 * - 같은 id 엣지는 evidence를 합친다.
 * - 병합 뒤 교차 판정을 고정 순서로 실행한다.
 *   8a: MCP 지문 병합 → skill 중복 경고 → 지침 복사본 비교.
 *   8b: 기본 skill 탐색 경로(readsFrom) → Orca 관계 정리 → 프로젝트 겹침
 *   (overlay) → ToolNode.counts 재계산.
 *   각 모듈은 state를 직접 갱신한다. 지침 복사본 비교는 본문 재읽기
 *   (SafeFs, 비동기)가 필요해 이 판정만 await한다.
 * - from/to가 노드 사전에 없는 엣지는 제거한다.
 * - 경고의 nodeIds가 존재하지 않는 노드를 가리키면 그 id만 제거한다
 *   (경고 자체는 유지). 남은 nodeIds를 각 노드의 warningIds에 연결한다.
 * - nodes·edges·warnings는 id순, errors는 adapter+path+code순으로
 *   정렬해 결정적 출력을 만든다.
 */
import type { AdapterOutput, ScanContext } from '../context';
import { createEmitter } from '../core/emitter';
import { recountToolCounts } from './counts';
import { resolveInstructionCopies } from './instructions';
import { mergeMcpDecls } from './mcp';
import { linkNativeSkillRoots } from './native-roots';
import { applyProjectOverlay, type ScopedOutput } from './overlay';
import { cleanupOrcaRelations } from './orca';
import { warnSkillDuplicates } from './skills';
import { compareStrings, type LinkerState } from './state';

export type { ScopedOutput };

/** errors 정렬 키: adapter + path + code. */
function errorKey(e: AdapterOutput['errors'][number]): string {
  return [e.adapter, e.path ?? '', e.code].join('\u0000');
}

export async function link(outputs: ScopedOutput[], ctx: ScanContext): Promise<AdapterOutput> {
  // ① 병합: emitter의 판정 기준을 재사용해 수행한다.
  const emitter = createEmitter();
  for (const { output } of outputs) {
    for (const node of output.nodes) emitter.addNode(node);
    for (const edge of output.edges) emitter.addEdge(edge);
    for (const warning of output.warnings) emitter.warn(warning);
    for (const error of output.errors) emitter.error(error);
  }
  const merged = emitter.output();

  // ② 교차 판정: 병합 뒤, 정렬 전에 고정 순서로 실행한다.
  const state: LinkerState = {
    nodes: new Map(merged.nodes.map((n) => [n.id, n])),
    edges: new Map(merged.edges.map((e) => [e.id, e])),
    warnings: [...merged.warnings],
  };
  mergeMcpDecls(state, ctx);
  warnSkillDuplicates(state, ctx);
  await resolveInstructionCopies(state, ctx);
  // readsFrom은 끝점 없는 엣지 정리(③)보다 먼저 만든다.
  await linkNativeSkillRoots(state, ctx);
  cleanupOrcaRelations(state);
  applyProjectOverlay(state, outputs, ctx);
  recountToolCounts(state);

  // ③ from/to가 없는 엣지 제거
  const nodeIds = new Set(state.nodes.keys());
  const edges = [...state.edges.values()].filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));

  // ④ 경고의 nodeIds를 존재하는 노드로 정리(경고는 유지)하고
  //    각 노드의 warningIds에 연결한다(중복 없이).
  const warnings = state.warnings.map((w) => {
    const kept = w.nodeIds.filter((id) => nodeIds.has(id));
    return kept.length === w.nodeIds.length ? w : { ...w, nodeIds: kept };
  });
  const extraWarnings = new Map<string, string[]>();
  for (const warning of warnings) {
    for (const nodeId of warning.nodeIds) {
      const list = extraWarnings.get(nodeId) ?? [];
      if (!list.includes(warning.id)) list.push(warning.id);
      extraWarnings.set(nodeId, list);
    }
  }
  const nodes = [...state.nodes.values()].map((node) => {
    const incoming = extraWarnings.get(node.id) ?? [];
    const mergedIds = [...node.warningIds];
    for (const id of incoming) {
      if (!mergedIds.includes(id)) mergedIds.push(id);
    }
    return { ...node, warningIds: mergedIds };
  });

  // ⑤ id 사전순 정렬로 결정성 확보
  nodes.sort((a, b) => compareStrings(a.id, b.id));
  edges.sort((a, b) => compareStrings(a.id, b.id));
  const sortedWarnings = [...warnings].sort((a, b) => compareStrings(a.id, b.id));
  const errors = [...merged.errors].sort((a, b) => compareStrings(errorKey(a), errorKey(b)));

  return { nodes, edges, warnings: sortedWarnings, errors };
}
