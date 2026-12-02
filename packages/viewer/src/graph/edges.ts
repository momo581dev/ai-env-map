/**
 * 카드 간 선 집계(toFlow.ts에서 분리, 150줄 규칙). 순수 함수다.
 *
 * - 카드 간 선은 linksTo·references·copiedFrom·hookedBy·invokes뿐이다.
 *   contains·providedBy는 선으로 그리지 않는다.
 * - 블록 끝점은 소유 카드로 바꾸고, 같은 카드 쌍은 하나로 합쳐 개수를 붙인다.
 *   confidence: confirmed=실선, possible·inferred=점선.
 */
import type { Confidence, EdgeKind, ScanResult } from '@ai-env/schema';

const DRAWN_KINDS: readonly EdgeKind[] = ['linksTo', 'references', 'copiedFrom', 'hookedBy', 'invokes'];
const CONFIDENCE_RANK: Record<Confidence, number> = { inferred: 0, possible: 1, confirmed: 2 };

/** 도구 쌍으로 합친 선 하나. confirmed가 아니면 점선이다. */
export type AggregatedEdge = {
  id: string;
  source: string;
  target: string;
  count: number;
  confidence: Confidence;
  dashed: boolean;
};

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
