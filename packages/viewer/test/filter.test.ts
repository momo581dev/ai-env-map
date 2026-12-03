/**
 * filterScanResult 순수 함수 테스트(10단계).
 * 입력은 테스트 안에서 만든 작은 가짜 ScanResult다. 실제 홈·fixtures를 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { edgeId, type AnyNode, type Edge, type ScanResult, type ToolNode } from '@ai-env/schema';
import { filterScanResult, groupOwnerOf, toolChoices, toolsOf } from '../src/graph/filter';

function baseNode(id: string, kind: AnyNode['kind'], name: string, extra: Record<string, unknown> = {}): AnyNode {
  return { id, kind, name, occurrences: [], warningIds: [], ...extra } as unknown as AnyNode;
}

function tool(id: string, name: string, extra: Record<string, unknown> = {}): AnyNode {
  return baseNode(id, 'tool', name, {
    toolId: 'claude-code', tier: 1, status: 'installed', partial: false, roots: [],
    counts: {}, errors: [],
    occurrences: [{ tool: 'claude-code', scope: 'global', badge: 'global', path: { path: '~/fake/tool', isSymlink: false }, evidence: [] }],
    ...extra,
  });
}

function edge(kind: Edge['kind'], from: string, to: string): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence: 'confirmed', evidence: [] };
}

function scan(partial: Partial<ScanResult>): ScanResult {
  return {
    schemaVersion: 1, generatedAt: '2026-01-01T00:00:00Z', scanner: { version: '0.0.0' },
    platform: 'darwin', scope: { kind: 'global' },
    nodes: [], edges: [], warnings: [], errors: [],
    stats: { tools: { installed: 1, notInstalled: 0, error: 0 }, nodes: 0, edges: 0, warnings: 0 },
    ...partial,
  };
}

const fixture = scan({
  nodes: [
    tool('tool:demo-a', 'Demo A'),
    tool('tool:demo-b', 'Demo B'),
    baseNode('skill:~/fake/a/x', 'skill', 'Shared Skill', {
      warningIds: ['w1'],
      occurrences: [
        { tool: 'claude-code', scope: 'global', badge: 'global', path: { path: '~/fake/a/x', isSymlink: false }, evidence: [] },
        { tool: 'codex', scope: 'global', badge: 'global', path: { path: '~/fake/b/x', isSymlink: false }, evidence: [] },
      ],
    }),
    baseNode('agent:claude-code:global:-:reviewer', 'subagent', 'reviewer', { owner: 'claude-code', format: 'markdown', frontmatterKeys: [] }),
    baseNode('mcp:fp:abcd1234', 'mcp-server', 'Demo MCP'),
  ],
  edges: [
    edge('contains', 'tool:demo-a', 'skill:~/fake/a/x'),
    edge('contains', 'tool:demo-a', 'agent:claude-code:global:-:reviewer'),
    edge('contains', 'tool:demo-b', 'mcp:fp:abcd1234'),
    edge('linksTo', 'skill:~/fake/a/x', 'tool:demo-b'),
  ],
  warnings: [{ id: 'w1', kind: 'skill-duplicate', severity: 'warning', message: 'demo', nodeIds: ['skill:~/fake/a/x'], evidence: [] }],
});

describe('filterScanResult', () => {
  it('빈 필터는 원본과 동일한 개수를 유지한다', () => {
    const out = filterScanResult(fixture, {});
    expect(out.nodes).toHaveLength(fixture.nodes.length);
    expect(out.edges).toHaveLength(fixture.edges.length);
    expect(out.warnings).toHaveLength(fixture.warnings.length);
  });

  it('이름 검색은 대소문자를 무시하고, 남은 블록의 소유 그룹도 유지한다', () => {
    const out = filterScanResult(fixture, { query: 'SHARED' });
    expect(out.nodes.map((n) => n.id)).toEqual(['tool:demo-a', 'skill:~/fake/a/x']);
    // 남은 노드끼리의 엣지만: contains(demo-a→skill)는 유지, linksTo(skill→demo-b)는 제거.
    expect(out.edges.map((e) => e.id)).toEqual([edgeId('contains', 'tool:demo-a', 'skill:~/fake/a/x')]);
    expect(out.warnings.map((w) => w.id)).toEqual(['w1']);
  });

  it('노드 종류 필터로 해당 종류와 소유 그룹만 남는다', () => {
    const out = filterScanResult(fixture, { kinds: ['subagent'] });
    expect(out.nodes.map((n) => n.id)).toEqual(['tool:demo-a', 'agent:claude-code:global:-:reviewer']);
    expect(out.edges).toHaveLength(1);
    expect(out.warnings).toHaveLength(0);
  });

  it('도구 필터는 occurrences 기준으로 판정한다(여러 도구가 쓰는 항목). 남은 블록의 소유 그룹도 유지된다', () => {
    const out = filterScanResult(fixture, { tools: ['codex'] });
    expect(out.nodes.map((n) => n.id)).toEqual(['tool:demo-a', 'skill:~/fake/a/x']);
  });

  it('도구 필터는 owner 필드 기준으로도 판정한다', () => {
    const out = filterScanResult(fixture, { tools: ['claude-code'] });
    expect(out.nodes.some((n) => n.id === 'agent:claude-code:global:-:reviewer')).toBe(true);
    expect(out.nodes.some((n) => n.id === 'mcp:fp:abcd1234')).toBe(false);
  });

  it('경고 있는 것만이면 경고 노드와 소유 그룹만 남는다', () => {
    const out = filterScanResult(fixture, { warningsOnly: true });
    expect(out.nodes.map((n) => n.id)).toEqual(['tool:demo-a', 'skill:~/fake/a/x']);
  });

  it('남은 노드가 없는 경고는 제거한다', () => {
    const out = filterScanResult(fixture, { query: '존재하지않는이름' });
    expect(out.nodes).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
  });
});

describe('filterScanResult readsFrom(기본 탐색) 확장', () => {
  const store = 'store:~/.agents/skills';
  const nativeFixture = scan({
    nodes: [tool('tool:codex', 'Codex CLI', { toolId: 'codex' }), tool('tool:opencode', 'opencode', { toolId: 'opencode' }), baseNode(store, 'shared-store', store)],
    edges: [edge('readsFrom', 'tool:codex', store), edge('readsFrom', 'tool:opencode', store)],
  });

  it('tools 필터는 readsFrom 대상(저장소 노드)과 엣지를 함께 남긴다', () => {
    const out = filterScanResult(nativeFixture, { tools: ['codex'] });
    expect(out.nodes.map((n) => n.id)).toEqual(['tool:codex', store]);
    expect(out.edges.map((e) => e.id)).toEqual([edgeId('readsFrom', 'tool:codex', store)]);
  });

  it('query만 쓰면 readsFrom 대상을 추가로 남기지 않는다', () => {
    const out = filterScanResult(nativeFixture, { query: 'codex' });
    expect(out.nodes.map((n) => n.id)).toEqual(['tool:codex']);
    expect(out.edges).toHaveLength(0);
  });
});

describe('toolsOf·toolChoices·groupOwnerOf', () => {
  it('toolsOf는 노드 종류별 소유 도구를 돌려준다', () => {
    const nodes = fixture.nodes;
    expect(toolsOf(nodes[0]! as ToolNode)).toEqual(['claude-code']);
    expect(toolsOf(nodes[2]!)).toEqual(['claude-code', 'codex']);
    expect(toolsOf(nodes[3]!)).toEqual(['claude-code']);
  });

  it('toolChoices는 등장 순서로 도구·개수를 돌려준다', () => {
    expect(toolChoices(fixture)).toEqual([
      { tool: 'claude-code', label: 'Claude Code', count: 4 },
      { tool: 'codex', label: 'Codex CLI', count: 1 },
    ]);
  });

  it('groupOwnerOf는 contains 기준 소유 그룹을 돌려준다', () => {
    const ownerOf = groupOwnerOf(fixture.nodes, fixture.edges);
    expect(ownerOf.get('agent:claude-code:global:-:reviewer')).toBe('tool:demo-a');
    expect(ownerOf.get('tool:demo-a')).toBe('tool:demo-a');
    expect(ownerOf.get('skill:~/fake/a/x')).toBe('tool:demo-a');
    expect(ownerOf.get('mcp:fp:abcd1234')).toBe('tool:demo-b');
  });
});
