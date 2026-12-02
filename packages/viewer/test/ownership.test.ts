/**
 * 소속 계산(buildOwnership) 회귀 테스트(리뷰 A-1).
 *
 * 핵심 회귀: 자식 엣지(plugin→skill)가 부모 엣지(tool→plugin)보다 먼저
 * 방출된 순서(실제 스캐너의 방출 순서)에서도 모든 블록이 카드에 속해야
 * 한다. 순환 contains로도 끝나야 한다.
 * 순수 함수 테스트만. 입력은 테스트 안에서 만든 가짜 ScanResult다.
 */
import { describe, expect, it } from 'vitest';
import { edgeId, type AnyNode, type Edge, type ScanResult } from '@ai-env/schema';
import { groupOwnerOf } from '../src/graph/filter';
import { buildOwnership } from '../src/graph/ownership';
import { toFlow } from '../src/graph/toFlow';

function baseNode(id: string, kind: AnyNode['kind'], name: string, extra: Record<string, unknown> = {}): AnyNode {
  return { id, kind, name, occurrences: [], warningIds: [], ...extra } as unknown as AnyNode;
}

function tool(id: string, name: string): AnyNode {
  return baseNode(id, 'tool', name, {
    toolId: 'claude-code', tier: 1, status: 'installed', partial: false, roots: [], counts: {}, errors: [],
    occurrences: [{ tool: 'claude-code', scope: 'global', badge: 'global', path: { path: '~/demo/tool', isSymlink: false }, evidence: [] }],
  });
}

function edge(kind: Edge['kind'], from: string, to: string): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence: 'confirmed', evidence: [] };
}

function scan(partial: Pick<ScanResult, 'nodes' | 'edges'>): ScanResult {
  return {
    schemaVersion: 1, generatedAt: '2026-01-01T00:00:00Z', scanner: { version: '0.0.0' },
    platform: 'darwin', scope: { kind: 'global' }, warnings: [], errors: [],
    stats: { tools: { installed: 0, notInstalled: 0, error: 0 }, nodes: 0, edges: 0, warnings: 0 },
    ...partial,
  };
}

const TOOL = 'tool:demo-a';
const PLUGIN = 'plugin:claude-code:user:demo';
const SKILL = 'skill:~/demo/a/plugin-skill';

/** 자식 엣지(plugin→skill)가 먼저, 부모 엣지(tool→plugin)가 뒤에 오는 순서. */
const childFirstEdges: Edge[] = [
  edge('contains', PLUGIN, SKILL),
  edge('contains', TOOL, PLUGIN),
];

const nodes: AnyNode[] = [
  tool(TOOL, 'Demo A'),
  baseNode(PLUGIN, 'plugin', 'demo-plugin', { owner: 'claude-code' }),
  baseNode(SKILL, 'skill', 'plugin-skill'),
];

describe('buildOwnership', () => {
  it('자식 엣지가 부모 엣지보다 먼저 와도 그룹 노드에서 BFS로 소속이 정해진다', () => {
    const ownerOf = buildOwnership(nodes, childFirstEdges);
    expect(ownerOf.get(TOOL)).toBe(TOOL);
    expect(ownerOf.get(PLUGIN)).toBe(TOOL);
    expect(ownerOf.get(SKILL)).toBe(TOOL);
  });

  it('contains에 순환이 있어도 끝나고 소속이 부여된다', () => {
    const a = 'skill:~/demo/c/a';
    const b = 'skill:~/demo/c/b';
    const ownerOf = buildOwnership(
      [tool(TOOL, 'Demo A'), baseNode(a, 'skill', 'a'), baseNode(b, 'skill', 'b')],
      [edge('contains', TOOL, a), edge('contains', a, b), edge('contains', b, a)],
    );
    expect(ownerOf.get(a)).toBe(TOOL);
    expect(ownerOf.get(b)).toBe(TOOL);
  });

  it('여러 그룹에 포함되면 노드 순서대로 먼저 닿은 그룹이 우선한다', () => {
    const store = 'store:~/.demo/skills';
    const ownerOf = buildOwnership(
      [tool(TOOL, 'Demo A'), baseNode(store, 'shared-store', '~/.demo/skills'), baseNode(SKILL, 'skill', 'shared-skill')],
      [edge('contains', TOOL, SKILL), edge('contains', store, SKILL)],
    );
    expect(ownerOf.get(SKILL)).toBe(TOOL);
  });
});

describe('toFlow(자식 엣지 우선 순서 회귀)', () => {
  it('모든 블록이 카드에 속한다', () => {
    const flow = toFlow(scan({ nodes, edges: childFirstEdges }));
    expect(flow.blockCount).toBe(2);
    const card = flow.groups.find((g) => g.id === TOOL);
    expect(card?.children.map((c) => c.id)).toEqual([PLUGIN, SKILL]);
    expect(card?.sections.map((s) => `${s.label} ${s.count}`)).toEqual(['Skills 1', 'Plugins 1']);
  });
});

describe('groupOwnerOf(자식 엣지 우선 순서 회귀)', () => {
  it('toFlow과 같은 BFS 규칙을 따른다', () => {
    const ownerOf = groupOwnerOf(nodes, childFirstEdges);
    expect(ownerOf.get(PLUGIN)).toBe(TOOL);
    expect(ownerOf.get(SKILL)).toBe(TOOL);
  });
});
