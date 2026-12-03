/**
 * readsFrom(기본 탐색) 엣지를 상세 패널 행으로 바꾸는 순수 함수(U5).
 *
 * - kind가 'readsFrom'인 엣지만 본다. from이 선택 노드면 'reads'(이 도구가
 *   읽는 경로), to가 선택 노드면 'readBy'(이 경로를 직접 읽는 도구)다.
 * - searchPath는 detail.searchPath(문자열)를 쓰고, 없으면 evidence[0].file,
 *   그것도 없으면 빈 문자열이다.
 */
import type { Confidence, Edge, ScanResult } from '@ai-env/schema';

export type NativeReadRow = {
  edgeId: string;
  direction: 'reads' | 'readBy';
  otherId: string;
  otherName: string;
  searchPath: string;
  confidence: Confidence;
};

function searchPathOf(e: Edge): string {
  const fromDetail = e.detail?.searchPath;
  if (typeof fromDetail === 'string' && fromDetail !== '') return fromDetail;
  return e.evidence[0]?.file ?? '';
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** nodeId 기준 readsFrom 엣지를 행으로 돌려준다. 정렬: direction → otherId → searchPath(사전순). */
export function nativeReadsOf(result: Pick<ScanResult, 'nodes' | 'edges'>, nodeId: string): NativeReadRow[] {
  const nameOf = new Map(result.nodes.map((n) => [n.id, n.name] as const));
  const rows: NativeReadRow[] = [];
  for (const e of result.edges) {
    if (e.kind !== 'readsFrom') continue;
    const reads = e.from === nodeId;
    const readBy = e.to === nodeId;
    if (!reads && !readBy) continue;
    const otherId = reads ? e.to : e.from;
    rows.push({
      edgeId: e.id,
      direction: reads ? 'reads' : 'readBy',
      otherId,
      otherName: nameOf.get(otherId) ?? otherId,
      searchPath: searchPathOf(e),
      confidence: e.confidence,
    });
  }
  return rows.sort((a, b) => cmp(a.direction, b.direction) || cmp(a.otherId, b.otherId) || cmp(a.searchPath, b.searchPath));
}
