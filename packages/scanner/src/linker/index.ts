/**
 * 링커: 어댑터 출력들을 하나로 합친다.
 *
 * - 같은 id 노드는 occurrences를 합치고 중복을 제거한다. 나머지 필드는
 *   먼저 들어온 값을 유지한다. 판정 기준은 emitter(core/emitter.ts)의
 *   것을 그대로 재사용한다(occurrenceKey, edgeId, warningId).
 * - 같은 id 엣지는 evidence를 합친다.
 * - from/to가 노드 사전에 없는 엣지는 제거한다.
 * - 경고의 nodeIds를 각 노드의 warningIds에 연결한다(중복 없이).
 * - nodes·edges·warnings는 id순, errors는 adapter+path+code순으로
 *   정렬해 결정적 출력을 만든다.
 *
 * TODO(8단계): MCP 지문 병합(mcp:fp:*), skill 중복(realpath) 경고,
 * 지침 복사본 비교, Orca 흔적 추론.
 */
import type { AdapterOutput, ScanContext } from '../context';
import { createEmitter } from '../core/emitter';

/** errors 정렬 키: adapter + path + code. */
function errorKey(e: AdapterOutput['errors'][number]): string {
  return [e.adapter, e.path ?? '', e.code].join('\u0000');
}

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function link(outputs: AdapterOutput[], _ctx: ScanContext): AdapterOutput {
  // 병합 자체는 emitter의 판정 기준을 재사용해 수행한다.
  const emitter = createEmitter();
  for (const out of outputs) {
    for (const node of out.nodes) emitter.addNode(node);
    for (const edge of out.edges) emitter.addEdge(edge);
    for (const warning of out.warnings) emitter.warn(warning);
    for (const error of out.errors) emitter.error(error);
  }
  const merged = emitter.output();

  // ③ from/to가 없는 엣지 제거
  const nodeIds = new Set(merged.nodes.map((n) => n.id));
  const edges = merged.edges.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to));

  // ④ 경고의 nodeIds를 노드 warningIds에 연결(중복 없이)
  const extraWarnings = new Map<string, string[]>();
  for (const warning of merged.warnings) {
    for (const nodeId of warning.nodeIds) {
      const list = extraWarnings.get(nodeId) ?? [];
      if (!list.includes(warning.id)) list.push(warning.id);
      extraWarnings.set(nodeId, list);
    }
  }
  const nodes = merged.nodes.map((node) => {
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
  const warnings = [...merged.warnings].sort((a, b) => compareStrings(a.id, b.id));
  const errors = [...merged.errors].sort((a, b) => compareStrings(errorKey(a), errorKey(b)));

  return { nodes, edges, warnings, errors };
}
