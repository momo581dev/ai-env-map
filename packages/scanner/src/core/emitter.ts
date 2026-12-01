/**
 * 어댑터 출력 수집기. 중복 병합과 결정적 ID 생성을 한곳에 모은다.
 *
 * - 같은 id 노드는 occurrences를 합치고, (tool, scope, badge, via, path.path)
 *   기준으로 중복을 제거한다. 나머지 필드는 먼저 들어온 값을 유지하고,
 *   기존 노드에 없던 선택 필드는 새 노드 값으로 채운다(리뷰 M4).
 * - 같은 id인데 kind가 같고 핵심 식별 필드(hook-group: matcher·managedBy,
 *   mcp-server: fingerprint)가 다르면 그 id를 collisions()로 노출한다.
 *   출력 형식은 바꾸지 않는 방어 점검용이다(리뷰 H3).
 * - 엣지 id는 schema의 `edgeId(kind, from, to)`다. 같은 id면 evidence를 합친다.
 * - 병합 헬퍼는 core/emitter-merge.ts에 있고, 링커도 같은 기준을 재사용한다.
 */
import { edgeId } from '@ai-env/schema';
import type { AnyNode, Edge, ScanError, Warning } from '@ai-env/schema';
import type { AdapterOutput } from '../context';
import {
  dedupeOccurrences,
  fillMissingFields,
  keyFieldConflict,
  mergeEvidence,
  mergeOccurrences,
  warningId,
} from './emitter-merge';

export { warningId };

/** 어댑터가 출력을 쌓는 인터페이스. */
export interface Emitter {
  addNode(node: AnyNode): void;
  addEdge(edge: Omit<Edge, 'id'>): void;
  warn(warning: Omit<Warning, 'id'>): void;
  error(error: ScanError): void;
  /** 핵심 식별 필드가 어긋난 노드 id 목록(정렬). 정상 스캔이면 빈 배열이다. */
  collisions(): string[];
  output(): AdapterOutput;
}

/** 문자열 사전순 비교(collisions 정렬용). */
function compareIds(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 빈 emitter를 만든다. 어댑터는 이것으로 출력을 쌓고 output()으로 내놓는다. */
export function createEmitter(): Emitter {
  const nodes = new Map<string, AnyNode>();
  const edges = new Map<string, Edge>();
  const warnings = new Map<string, Warning>();
  const errors: ScanError[] = [];
  const collisions = new Set<string>();

  return {
    addNode(node) {
      const existing = nodes.get(node.id);
      if (!existing) {
        nodes.set(node.id, { ...node, occurrences: dedupeOccurrences(node.occurrences) });
        return;
      }
      if (keyFieldConflict(existing, node)) collisions.add(node.id);
      fillMissingFields(existing, node);
      existing.occurrences = mergeOccurrences(existing.occurrences, node.occurrences);
    },

    addEdge(edge) {
      const id = edgeId(edge.kind, edge.from, edge.to);
      const existing = edges.get(id);
      if (!existing) {
        edges.set(id, { ...edge, id });
        return;
      }
      existing.evidence = mergeEvidence(existing.evidence, edge.evidence);
    },

    warn(warning) {
      const id = warningId(warning);
      if (warnings.has(id)) return;
      warnings.set(id, { ...warning, id });
    },

    error(error) {
      errors.push(error);
    },

    output() {
      return {
        nodes: [...nodes.values()],
        edges: [...edges.values()],
        warnings: [...warnings.values()],
        errors,
      };
    },

    collisions() {
      return [...collisions].sort(compareIds);
    },
  };
}
