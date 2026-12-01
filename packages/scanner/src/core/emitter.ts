/**
 * 어댑터 출력 수집기. 중복 병합과 결정적 ID 생성을 한곳에 모은다.
 *
 * - 같은 id 노드는 occurrences를 합치고, (tool, scope, badge, via, path.path)
 *   기준으로 중복을 제거한다. 나머지 필드는 먼저 들어온 값을 유지한다.
 * - 엣지 id는 schema의 `edgeId(kind, from, to)`다. 같은 id면 evidence를 합친다.
 * - 경고 id는 `${kind}:` + sha256(정렬된 nodeIds와 evidence file 조인) 앞 12자다.
 *   같은 id 경고는 한 번만 남긴다.
 */
import { createHash } from 'node:crypto';
import { edgeId } from '@ai-env/schema';
import type { AnyNode, Edge, Evidence, Occurrence, ScanError, Warning } from '@ai-env/schema';
import type { AdapterOutput } from '../context';

/** 어댑터가 출력을 쌓는 인터페이스. */
export interface Emitter {
  addNode(node: AnyNode): void;
  addEdge(edge: Omit<Edge, 'id'>): void;
  warn(warning: Omit<Warning, 'id'>): void;
  error(error: ScanError): void;
  output(): AdapterOutput;
}

function occurrenceKey(o: Occurrence): string {
  return [o.tool, o.scope, o.badge, o.via ?? '', o.path.path].join('\u0000');
}

function evidenceKey(e: Evidence): string {
  return JSON.stringify(e);
}

/** 경고의 결정적 ID. nodeIds와 evidence file을 정렬해 조인한 뒤 해시한다. */
export function warningId(warning: Omit<Warning, 'id'>): string {
  const nodeIds = [...warning.nodeIds].sort().join('\u0000');
  const files = warning.evidence.map((e) => e.file).sort().join('\u0000');
  const hash = createHash('sha256')
    .update(`${nodeIds}\u0000${files}`, 'utf8')
    .digest('hex')
    .slice(0, 12);
  return `${warning.kind}:${hash}`;
}

function dedupeOccurrences(occurrences: Occurrence[]): Occurrence[] {
  const seen = new Set<string>();
  const out: Occurrence[] = [];
  for (const occ of occurrences) {
    const key = occurrenceKey(occ);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(occ);
  }
  return out;
}

function mergeEvidence(existing: Evidence[], incoming: Evidence[]): Evidence[] {
  const seen = new Set(existing.map(evidenceKey));
  const out = [...existing];
  for (const ev of incoming) {
    const key = evidenceKey(ev);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ev);
  }
  return out;
}

/** 빈 emitter를 만든다. 어댑터는 이것으로 출력을 쌓고 output()으로 내놓는다. */
export function createEmitter(): Emitter {
  const nodes = new Map<string, AnyNode>();
  const edges = new Map<string, Edge>();
  const warnings = new Map<string, Warning>();
  const errors: ScanError[] = [];

  return {
    addNode(node) {
      const existing = nodes.get(node.id);
      if (!existing) {
        nodes.set(node.id, { ...node, occurrences: dedupeOccurrences(node.occurrences) });
        return;
      }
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
  };
}

function mergeOccurrences(existing: Occurrence[], incoming: Occurrence[]): Occurrence[] {
  const seen = new Set(existing.map(occurrenceKey));
  const out = [...existing];
  for (const occ of incoming) {
    const key = occurrenceKey(occ);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(occ);
  }
  return out;
}
