/**
 * emitter·링커가 공유하는 노드 병합 헬퍼(emitter.ts에서 분리, 150줄 규칙).
 *
 * - occurrence 동일성은 (tool, scope, badge, via, path.path)다.
 * - 병합 시 기존 노드에 undefined인 선택 필드는 새 노드 값으로 채운다(리뷰 M4).
 *   이미 값이 있으면 먼저 값을 유지하고, 배열·객체 필드도 절대 덮지 않는다.
 * - 같은 id·같은 kind인데 핵심 식별 필드가 다르면 ID 충돌 후보로 본다(리뷰 H3).
 */
import { createHash } from 'node:crypto';
import type { AnyNode, Evidence, Occurrence, Warning } from '@ai-env/schema';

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

export function dedupeOccurrences(occurrences: Occurrence[]): Occurrence[] {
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

export function mergeEvidence(existing: Evidence[], incoming: Evidence[]): Evidence[] {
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

export function mergeOccurrences(existing: Occurrence[], incoming: Occurrence[]): Occurrence[] {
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

/**
 * 같은 id·같은 kind인데 핵심 식별 필드가 다르면 참(ID 충돌 후보, 리뷰 H3).
 * hook-group은 matcher·managedBy, mcp-server는 fingerprint를 본다.
 */
export function keyFieldConflict(a: AnyNode, b: AnyNode): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'hook-group' && b.kind === 'hook-group') {
    return a.matcher !== b.matcher || a.managedBy !== b.managedBy;
  }
  if (a.kind === 'mcp-server' && b.kind === 'mcp-server') {
    return a.fingerprint !== b.fingerprint;
  }
  return false;
}

/**
 * 기존 노드에 undefined인 선택 필드를 새 노드 값으로 채운다(리뷰 M4).
 * 이미 값이 있으면 먼저 값을 유지하고, occurrences는 호출부가 따로 합친다.
 */
export function fillMissingFields(existing: AnyNode, incoming: AnyNode): void {
  const target = existing as unknown as Record<string, unknown>;
  const source = incoming as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(source)) {
    if (key === 'id' || key === 'kind' || key === 'occurrences') continue;
    if (value === undefined || target[key] !== undefined) continue;
    target[key] = value;
  }
}
