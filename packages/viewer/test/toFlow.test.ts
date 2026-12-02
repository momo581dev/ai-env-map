/**
 * toFlow 순수 함수 테스트(9b 단계).
 * 입력은 테스트 안에서 만든 작은 가짜 ScanResult(평범한 이름만)다.
 * 실제 홈·fixtures를 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { edgeId, type AnyNode, type Edge, type OriginBadge, type ScanResult, type ToolNode } from '@ai-env/schema';
import { toFlow } from '../src/graph/toFlow';

function baseNode(id: string, kind: AnyNode['kind'], name: string, extra: Record<string, unknown> = {}): AnyNode {
  return { id, kind, name, occurrences: [], warningIds: [], ...extra } as unknown as AnyNode;
}

function tool(id: string, name: string, tier: 1 | 2 | 3, opts: { status?: ToolNode['status']; counts?: ToolNode['counts']; badges?: OriginBadge[] } = {}): AnyNode {
  return baseNode(id, 'tool', name, {
    toolId: 'claude-code', tier, status: opts.status ?? 'installed', partial: false, roots: [],
    counts: opts.counts ?? {}, errors: [],
    occurrences: (opts.badges ?? []).map((badge) => ({
      tool: 'claude-code' as const, scope: 'global' as const, badge,
      path: { path: '~/demo/tool', isSymlink: false }, evidence: [],
    })),
  });
}

function edge(kind: Edge['kind'], from: string, to: string, confidence: Edge['confidence'] = 'confirmed'): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence, evidence: [] };
}

function scan(partial: Pick<ScanResult, 'nodes' | 'edges'>): ScanResult {
  return {
    schemaVersion: 1, generatedAt: '2026-01-01T00:00:00Z', scanner: { version: '0.0.0' },
    platform: 'darwin', scope: { kind: 'global' }, warnings: [], errors: [],
    stats: { tools: { installed: 0, notInstalled: 0, error: 0 }, nodes: 0, edges: 0, warnings: 0 },
    ...partial,
  };
}

describe('toFlow', () => {
  it('도구·공유 저장소는 그룹이고, contains 항목은 카드 안 블록(종류별 접힘 목록)이 된다', () => {
    const flow = toFlow(scan({
      nodes: [
        tool('tool:demo-a', 'Demo A', 1),
        baseNode('skill:~/a/demo', 'skill', 'demo-skill'),
        baseNode('mcp:fp:abcd1234', 'mcp-server', 'shared-mcp'),
        baseNode('store:~/.agents/skills', 'shared-store', '~/.agents/skills'),
      ],
      edges: [
        edge('contains', 'tool:demo-a', 'skill:~/a/demo'),
        edge('contains', 'tool:demo-a', 'mcp:fp:abcd1234'),
      ],
    }));
    expect(flow.groups.map((g) => g.id)).toEqual(['tool:demo-a', 'store:~/.agents/skills']);
    const card = flow.groups.find((g) => g.id === 'tool:demo-a');
    expect(card?.sections.map((s) => `${s.label} ${s.count}`)).toEqual(['Skills 1', 'MCP 1']);
    expect(card?.children.map((c) => c.id)).toEqual(['skill:~/a/demo', 'mcp:fp:abcd1234']);
    expect(flow.blockCount).toBe(2);
  });

  it('contains·providedBy는 선으로 그리지 않는다', () => {
    const flow = toFlow(scan({
      nodes: [tool('tool:demo-a', 'Demo A', 1), tool('tool:demo-b', 'Demo B', 1), baseNode('skill:~/a/demo', 'skill', 'demo-skill')],
      edges: [
        edge('contains', 'tool:demo-a', 'skill:~/a/demo'),
        edge('providedBy', 'skill:~/a/demo', 'plugin:demo:x'),
        edge('linksTo', 'tool:demo-a', 'tool:demo-b'),
      ],
    }));
    expect(flow.edges).toHaveLength(1);
    expect(flow.edges[0]?.id).toBe('agg:tool:demo-a->tool:demo-b');
  });

  it('같은 도구 쌍의 선은 하나로 합치고 개수·신뢰도를 합친다. 점선은 confirmed가 아닐 때다', () => {
    const flow = toFlow(scan({
      nodes: [
        tool('tool:demo-a', 'Demo A', 1),
        tool('tool:demo-b', 'Demo B', 1),
        baseNode('skill:~/a/x', 'skill', 'x'),
        baseNode('skill:~/b/x', 'skill', 'x'),
        baseNode('instr:~/a/AGENTS.md', 'instruction', 'AGENTS.md'),
        baseNode('instr:~/b/AGENTS.md', 'instruction', 'AGENTS.md'),
      ],
      edges: [
        edge('contains', 'tool:demo-a', 'skill:~/a/x'),
        edge('contains', 'tool:demo-a', 'instr:~/a/AGENTS.md'),
        edge('contains', 'tool:demo-b', 'skill:~/b/x'),
        edge('contains', 'tool:demo-b', 'instr:~/b/AGENTS.md'),
        edge('linksTo', 'skill:~/b/x', 'skill:~/a/x'),
        edge('references', 'instr:~/b/AGENTS.md', 'instr:~/a/AGENTS.md', 'possible'),
        edge('copiedFrom', 'instr:~/b/AGENTS.md', 'instr:~/a/AGENTS.md', 'inferred'),
      ],
    }));
    expect(flow.edges).toHaveLength(1);
    expect(flow.edges[0]?.count).toBe(3);
    expect(flow.edges[0]?.confidence).toBe('confirmed');
    expect(flow.edges[0]?.dashed).toBe(false);
    const dashed = toFlow(scan({
      nodes: [tool('tool:demo-a', 'Demo A', 1), baseNode('orch:orca', 'orchestrator', 'Orca')],
      edges: [edge('hookedBy', 'tool:demo-a', 'orch:orca', 'possible')],
    }));
    expect(dashed.edges[0]?.confidence).toBe('possible');
    expect(dashed.edges[0]?.dashed).toBe(true);
    const inferred = toFlow(scan({
      nodes: [tool('tool:demo-a', 'Demo A', 1), tool('tool:demo-b', 'Demo B', 1)],
      edges: [edge('invokes', 'tool:demo-a', 'tool:demo-b', 'inferred')],
    }));
    expect(inferred.edges[0]?.dashed).toBe(true);
  });

  it('Tier 3 도구는 "감지됨 · skill N개" 접힌 카드다', () => {
    const flow = toFlow(scan({ nodes: [tool('tool:tier3:foo', 'tier3:foo', 3, { counts: { skills: 2 } })], edges: [] }));
    const card = flow.groups[0];
    expect(card?.collapsedLabel).toBe('감지됨 · skill 2개');
    expect(card?.sections).toEqual([]);
    expect(card?.children).toEqual([]);
  });

  it('미설치 도구는 상태 배지 값을 갖고, 프로젝트 겹침이면 출처 배지를 표시한다', () => {
    const flow = toFlow(scan({
      nodes: [
        tool('tool:demo-c', 'Demo C', 1, { status: 'not-installed' }),
        tool('tool:demo-d', 'Demo D', 1, { badges: ['global', 'project'] }),
      ],
      edges: [],
    }));
    expect(flow.groups.find((g) => g.id === 'tool:demo-c')?.status).toBe('not-installed');
    expect(flow.groups.find((g) => g.id === 'tool:demo-d')?.originBadges).toEqual(['global', 'project']);
  });
});
