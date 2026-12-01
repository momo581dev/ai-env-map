/**
 * 링커 교차 판정 ①: MCP 지문 병합(design.md 5절 "MCP 동일성").
 *
 * - 같은 지문(fingerprint)의 mcpdecl:* 선언을 정규 노드 mcp:fp:<지문> 하나로 묶는다.
 *   동일성은 이름이 아니라 실행 지문으로 판정한다.
 * - transport 'unknown' 선언은 병합에서 제외한다(리뷰 H4). 지문에 선언 식별자가
 *   섞여 선언마다 고유하므로, 노드는 그대로 두되 id만 mcp:fp:<고유지문>으로
 *   바꿔 정규 형태를 유지한다.
 * - mcpdecl:*를 가리키던 엣지는 정규 id로 재계산하고, 같은 id 엣지는 evidence를 합친다.
 * - 이름 충돌 경고는 mcp-names.ts가 담당한다(150줄 규칙 분리).
 */
import type { AnyNode, Edge, McpServerNode } from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';
import { mcpFpId } from '../core/ids';
import type { ScanContext } from '../context';
import { compareStrings, dedupeOccurrences, mergeEvidence, unionSorted, type LinkerState } from './state';
import { warnNameConflicts } from './mcp-names';

function isDecl(node: AnyNode): node is McpServerNode {
  return node.kind === 'mcp-server' && node.id.startsWith('mcpdecl:');
}

/** transport 'unknown' 선언: 지문이 선언마다 고유라 묶지 않는다(리뷰 H4). */
function isUnknownDecl(node: McpServerNode): boolean {
  return node.transport === 'unknown';
}

/**
 * unknown 선언을 묶지 않고 id만 정규 형태(mcp:fp:<고유지문>)로 바꾼다.
 * 같은 정규 id가 이미 있으면(동일 선언 중복 방어) occurrences만 합친다.
 */
function normalizeUnknown(state: LinkerState, decl: McpServerNode, remap: Map<string, string>): void {
  const canonicalId = mcpFpId(decl.fingerprint);
  state.nodes.delete(decl.id);
  remap.set(decl.id, canonicalId);
  const existing = state.nodes.get(canonicalId);
  if (existing?.kind === 'mcp-server') {
    existing.occurrences = dedupeOccurrences([...existing.occurrences, ...decl.occurrences]);
    return;
  }
  state.nodes.set(canonicalId, { ...decl, id: canonicalId });
}

/** enabled 병합: 하나라도 true면 true, 모두 false면 false, 그 외 undefined. */
function mergeEnabled(decls: McpServerNode[]): boolean | undefined {
  if (decls.some((d) => d.enabled === true)) return true;
  if (decls.every((d) => d.enabled === false)) return false;
  return undefined;
}

/**
 * 지문 묶음을 정규 노드로 만든다.
 * 이름은 묶인 선언 이름 중 사전순 첫 값, 나머지는 aliases(정렬)로 둔다.
 * transport·command·args·url은 첫 선언(id 사전순) 기준, envKeys·headerKeys는 합집합 정렬.
 */
function buildCanonical(first: McpServerNode, decls: McpServerNode[]): McpServerNode {
  const sorted = [...decls].sort((a, b) => compareStrings(a.id, b.id));
  const names = unionSorted(sorted.map((d) => [d.name, ...d.aliases]));
  const enabled = mergeEnabled(sorted);
  return {
    id: mcpFpId(first.fingerprint),
    kind: 'mcp-server',
    name: names[0] ?? '',
    transport: first.transport,
    fingerprint: first.fingerprint,
    ...(first.command !== undefined ? { command: first.command } : {}),
    ...(first.args !== undefined ? { args: [...first.args] } : {}),
    ...(first.url !== undefined ? { url: first.url } : {}),
    envKeys: unionSorted(sorted.map((d) => d.envKeys)),
    headerKeys: unionSorted(sorted.map((d) => d.headerKeys)),
    ...(enabled !== undefined ? { enabled } : {}),
    aliases: names.slice(1),
    occurrences: dedupeOccurrences(sorted.flatMap((d) => d.occurrences)),
    warningIds: [],
  };
}

/** mcpdecl:*를 가리키던 엣지의 from/to를 정규 id로 바꾼다(같은 id면 evidence 합침). */
function rewriteEdges(state: LinkerState, declToCanonical: Map<string, string>): void {
  const remap = (id: string): string => declToCanonical.get(id) ?? id;
  const next = new Map<string, Edge>();
  for (const edge of state.edges.values()) {
    const from = remap(edge.from);
    const to = remap(edge.to);
    if (from === to) continue; // 병합으로 자기 자신을 가리키게 된 엣지는 버린다.
    const id = edgeId(edge.kind, from, to);
    const existing = next.get(id);
    if (!existing) {
      next.set(id, { ...edge, id, from, to });
    } else {
      existing.evidence = mergeEvidence(existing.evidence, edge.evidence);
    }
  }
  state.edges = next;
}

/** mcpdecl:* 선언을 지문 기준 정규 노드로 병합한다(ctx는 판정에 쓰이지 않는다). */
export function mergeMcpDecls(state: LinkerState, _ctx: ScanContext): void {
  const decls = [...state.nodes.values()].filter(isDecl);
  if (decls.length === 0) return;
  const declToCanonical = new Map<string, string>();
  const groups = new Map<string, McpServerNode[]>();
  for (const decl of decls) {
    if (isUnknownDecl(decl)) {
      normalizeUnknown(state, decl, declToCanonical);
      continue;
    }
    const list = groups.get(decl.fingerprint) ?? [];
    list.push(decl);
    groups.set(decl.fingerprint, list);
  }
  for (const declsOfFp of groups.values()) {
    const first = declsOfFp[0];
    if (!first) continue;
    const canonical = buildCanonical(first, declsOfFp);
    for (const decl of declsOfFp) {
      state.nodes.delete(decl.id);
      declToCanonical.set(decl.id, canonical.id);
    }
    const existing = state.nodes.get(canonical.id);
    if (existing?.kind === 'mcp-server') {
      // 같은 정규 노드가 이미 있으면(방어) occurrences만 합친다.
      existing.occurrences = dedupeOccurrences([...existing.occurrences, ...canonical.occurrences]);
    } else {
      state.nodes.set(canonical.id, canonical);
    }
  }
  rewriteEdges(state, declToCanonical);
  warnNameConflicts(state);
}
