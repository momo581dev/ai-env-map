/**
 * 어댑터 출력 결합 유틸.
 *
 * - mergeOutputs는 배열을 단순 연결한다. 중복 병합은 링커(link)가 담당한다.
 * - 빈 출력은 어댑터 스텁이 공통으로 쓴다.
 */
import type { AdapterOutput } from '../context';

/** 빈 어댑터 출력. */
export function emptyOutput(): AdapterOutput {
  return { nodes: [], edges: [], warnings: [], errors: [] };
}

/** 여러 어댑터 출력을 순서대로 이어 붙인다. */
export function mergeOutputs(...outs: AdapterOutput[]): AdapterOutput {
  const merged = emptyOutput();
  for (const out of outs) {
    merged.nodes.push(...out.nodes);
    merged.edges.push(...out.edges);
    merged.warnings.push(...out.warnings);
    merged.errors.push(...out.errors);
  }
  return merged;
}
