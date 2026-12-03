/**
 * 카드 간 선 집계(toFlow.ts에서 분리, 150줄 규칙). 순수 함수다.
 *
 * - 카드 간 선은 linksTo·references·copiedFrom·hookedBy·invokes·readsFrom이다.
 *   contains·providedBy는 선으로 그리지 않는다.
 * - readsFrom은 도구가 기본 동작으로 직접 읽는 skill 디렉터리(NATIVE_READ_LABEL)다.
 *   개수(count)에 세지 않고, 라벨에 "기본 탐색" 표기를 붙인다.
 * - 블록 끝점은 소유 카드로 바꾸고, 같은 카드 쌍은 하나로 합쳐 개수를 붙인다.
 *   confidence: confirmed=실선, possible·inferred=점선.
 */
import type { Confidence, EdgeKind, ScanResult } from '@ai-env/schema';

const DRAWN_KINDS: readonly EdgeKind[] = ['linksTo', 'references', 'copiedFrom', 'hookedBy', 'invokes', 'readsFrom'];
export const NATIVE_READ_LABEL = '기본 탐색';
const CONFIDENCE_RANK: Record<Confidence, number> = { inferred: 0, possible: 1, confirmed: 2 };

/** 도구 쌍으로 합친 선 하나. confirmed가 아니면 점선이다. */
export type AggregatedEdge = {
  id: string;
  source: string;
  target: string;
  /** readsFrom을 뺀 실선 개수. */
  count: number;
  /** 합쳐진 엣지 중 readsFrom(기본 탐색)이 하나라도 있으면 true. */
  nativeRead: boolean;
  /** 표시 라벨. count·nativeRead 조합(예: '2개 · 기본 탐색'). */
  label: string;
  confidence: Confidence;
  dashed: boolean;
};

function labelFor(count: number, nativeRead: boolean): string {
  if (count > 0 && nativeRead) return `${count}개 · ${NATIVE_READ_LABEL}`;
  if (nativeRead) return NATIVE_READ_LABEL;
  return `${count}개`;
}

/** 카드 간 선: 블록 끝점은 소유 카드로 바꾸고, 같은 쌍은 하나로 합친다. */
export function aggregateEdges(result: ScanResult, ownerOf: Map<string, string>): AggregatedEdge[] {
  const merged = new Map<string, AggregatedEdge>();
  for (const e of result.edges) {
    if (!DRAWN_KINDS.includes(e.kind)) continue;
    const from = ownerOf.get(e.from);
    const to = ownerOf.get(e.to);
    if (from === undefined || to === undefined || from === to) continue;
    const [source, target] = from < to ? [from, to] : [to, from];
    const key = `${source}->${target}`;
    const native = e.kind === 'readsFrom';
    const prev = merged.get(key);
    if (prev === undefined) {
      merged.set(key, { id: `agg:${key}`, source, target, count: native ? 0 : 1, nativeRead: native, label: '', confidence: e.confidence, dashed: e.confidence !== 'confirmed' });
    } else {
      prev.count += native ? 0 : 1;
      prev.nativeRead ||= native;
      if (CONFIDENCE_RANK[e.confidence] > CONFIDENCE_RANK[prev.confidence]) {
        prev.confidence = e.confidence;
        prev.dashed = e.confidence !== 'confirmed';
      }
    }
  }
  for (const e of merged.values()) e.label = labelFor(e.count, e.nativeRead);
  return [...merged.values()];
}
