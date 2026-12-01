/**
 * 링커 교차 판정 ①: MCP 지문 병합(design.md 5절 "MCP 동일성").
 *
 * - 같은 지문(fingerprint)의 mcpdecl:* 선언을 정규 노드 mcp:fp:<지문> 하나로 묶는다.
 *   동일성은 이름이 아니라 실행 지문으로 판정한다.
 * - mcpdecl:*를 가리키던 엣지는 정규 id로 재계산하고, 같은 id 엣지는 evidence를 합친다.
 * - 지문을 여러 도구가 공유하는지는 뷰어가 occurrences에서 계산하므로 노드·엣지에
 *   아무것도 추가하지 않는다.
 * - 같은 이름(name 또는 aliases)이 서로 다른 지문의 정규 노드에 있으면
 *   mcp-name-conflict 경고를 남긴다.
 */
import type { AnyNode, Edge, Evidence, McpServerNode } from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';
import { mcpFpId } from '../core/ids';
import type { ScanContext } from '../context';
import { compareStrings, dedupeOccurrences, mergeEvidence, pushWarning, unionSorted, type LinkerState } from './state';

function isDecl(node: AnyNode): node is McpServerNode {
  return node.kind === 'mcp-server' && node.id.startsWith('mcpdecl:');
}

/** 지문별로 mcpdecl 선언을 묶는다. */
function groupByFingerprint(state: LinkerState): Map<string, McpServerNode[]> {
  const groups = new Map<string, McpServerNode[]>();
  for (const node of state.nodes.values()) {
    if (!isDecl(node)) continue;
    const list = groups.get(node.fingerprint) ?? [];
    list.push(node);
    groups.set(node.fingerprint, list);
  }
  return groups;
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

/** 같은 이름이 서로 다른 지문의 정규 노드 2개 이상에 있으면 경고를 남긴다. */
function warnNameConflicts(state: LinkerState): void {
  const byName = new Map<string, McpServerNode[]>();
  for (const node of state.nodes.values()) {
    if (node.kind !== 'mcp-server') continue;
    for (const name of new Set([node.name, ...node.aliases])) {
      const list = byName.get(name) ?? [];
      list.push(node);
      byName.set(name, list);
    }
  }
  for (const [name, nodes] of [...byName.entries()].sort((a, b) => compareStrings(a[0], b[0]))) {
    const nodeIds = [...new Set(nodes.map((n) => n.id))].sort(compareStrings);
    if (nodeIds.length < 2) continue;
    const evidence: Evidence[] = [];
    for (const id of nodeIds) {
      const first = state.nodes.get(id)?.occurrences[0]?.evidence[0];
      if (first) evidence.push(first);
    }
    pushWarning(state, {
      kind: 'mcp-name-conflict',
      severity: 'warning',
      message: `MCP 이름 '${name}'이 서로 다른 실행 설정으로 정의되어 있습니다`,
      nodeIds,
      evidence,
    });
  }
}

/** mcpdecl:* 선언을 지문 기준 정규 노드로 병합한다(ctx는 판정에 쓰이지 않는다). */
export function mergeMcpDecls(state: LinkerState, _ctx: ScanContext): void {
  const groups = groupByFingerprint(state);
  if (groups.size === 0) return;
  const declToCanonical = new Map<string, string>();
  for (const decls of groups.values()) {
    const first = decls[0];
    if (!first) continue;
    const canonical = buildCanonical(first, decls);
    for (const decl of decls) {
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
