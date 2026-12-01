/**
 * 링커 교차 판정 모듈이 공유하는 상태와 헬퍼.
 *
 * - 각 판정 모듈은 (state, ctx) => void 형태의 순수 변환이고, 입력 상태를 직접 갱신한다.
 * - 결정적 규칙은 emitter(core/emitter.ts)와 같은 기준을 쓴다(occurrenceKey,
 *   evidence 병합, warningId).
 */
import type { AnyNode, Edge, Evidence, Occurrence, Warning } from '@ai-env/schema';
import { warningId } from '../core/emitter';

/** 교차 판정 대상 상태. link()가 emitter 병합 결과를 Map으로 담아 넘긴다. */
export interface LinkerState {
  nodes: Map<string, AnyNode>;
  edges: Map<string, Edge>;
  warnings: Warning[];
}

/** 문자열 사전순 비교(결정적 정렬용). */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** emitter와 같은 occurrence 동일성 기준(tool, scope, badge, via, path.path). */
function occurrenceKey(o: Occurrence): string {
  return [o.tool, o.scope, o.badge, o.via ?? '', o.path.path].join('\u0000');
}

/**
 * occurrence를 합치고 중복을 제거한다. key 순으로 정렬해 입력 순서와 무관한
 * 결정적 결과를 보장한다.
 */
export function dedupeOccurrences(list: Occurrence[]): Occurrence[] {
  const seen = new Map<string, Occurrence>();
  for (const occ of list) {
    const key = occurrenceKey(occ);
    if (!seen.has(key)) seen.set(key, occ);
  }
  return [...seen.entries()].sort((a, b) => compareStrings(a[0], b[0])).map(([, occ]) => occ);
}

/** evidence를 JSON 표기 기준으로 합친다(emitter와 같은 규칙). */
export function mergeEvidence(existing: Evidence[], incoming: Evidence[]): Evidence[] {
  const seen = new Set(existing.map((e) => JSON.stringify(e)));
  const out = [...existing];
  for (const ev of incoming) {
    const key = JSON.stringify(ev);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
  }
  return out;
}

/** 경고를 결정적 id로 붙인다. 같은 id 경고는 한 번만 남긴다(emitter와 같은 규칙). */
export function pushWarning(state: LinkerState, warning: Omit<Warning, 'id'>): void {
  const id = warningId(warning);
  if (state.warnings.some((w) => w.id === id)) return;
  state.warnings.push({ ...warning, id });
}

/** 문자열 배열들의 합집합. 중복을 제거하고 사전순으로 정렬한다. */
export function unionSorted(lists: string[][]): string[] {
  return [...new Set(lists.flat())].sort(compareStrings);
}
