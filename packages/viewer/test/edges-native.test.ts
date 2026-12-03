/**
 * readsFrom(기본 탐색) 선 집계 테스트(U4).
 * 입력은 테스트 안에서 만든 작은 가짜 ScanResult다(평범한 이름만).
 * 실제 홈·fixtures를 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { edgeId, type AnyNode, type Edge, type ScanResult } from '@ai-env/schema';
import { NATIVE_READ_LABEL, aggregateEdges } from '../src/graph/edges';
import { buildOwnership } from '../src/graph/ownership';

function baseNode(id: string, kind: AnyNode['kind'], name: string): AnyNode {
  return { id, kind, name, occurrences: [], warningIds: [] } as unknown as AnyNode;
}

function tool(id: string, name: string): AnyNode {
  return {
    id, kind: 'tool', name, occurrences: [], warningIds: [],
    toolId: 'codex', tier: 1, status: 'installed', partial: false, roots: [], counts: {}, errors: [],
  } as unknown as AnyNode;
}

function edge(kind: Edge['kind'], from: string, to: string, confidence: Edge['confidence'] = 'confirmed'): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence, evidence: [{ file: '~/.agents/skills' }] };
}

function scan(partial: Pick<ScanResult, 'nodes' | 'edges'>): ScanResult {
  return {
    schemaVersion: 1, generatedAt: '2026-01-01T00:00:00Z', scanner: { version: '0.0.0' },
    platform: 'darwin', scope: { kind: 'global' }, warnings: [], errors: [],
    stats: { tools: { installed: 0, notInstalled: 0, error: 0 }, nodes: 0, edges: 0, warnings: 0 },
    ...partial,
  };
}

const CODEX = 'tool:codex';
const STORE = 'store:~/.agents/skills';

function aggregate(partial: Pick<ScanResult, 'nodes' | 'edges'>) {
  const result = scan(partial);
  return aggregateEdges(result, buildOwnership(result.nodes, result.edges));
}

describe('aggregateEdges readsFrom(기본 탐색)', () => {
  it('readsFrom만 있는 쌍은 count 0, nativeRead true, 라벨 "기본 탐색"이다', () => {
    const edges = aggregate({
      nodes: [tool(CODEX, 'Codex CLI'), baseNode(STORE, 'shared-store', '~/.agents/skills')],
      edges: [edge('readsFrom', CODEX, STORE)],
    });
    expect(edges).toHaveLength(1);
    expect(edges[0]?.count).toBe(0);
    expect(edges[0]?.nativeRead).toBe(true);
    expect(edges[0]?.label).toBe(NATIVE_READ_LABEL);
    expect(edges[0]?.label).toBe('기본 탐색');
  });

  it('linksTo 2개와 readsFrom이 섞이면 count 2, 라벨 "2개 · 기본 탐색"이다', () => {
    const edges = aggregate({
      nodes: [tool(CODEX, 'Codex CLI'), baseNode(STORE, 'shared-store', '~/.agents/skills')],
      edges: [edge('linksTo', CODEX, STORE), edge('linksTo', CODEX, STORE), edge('readsFrom', CODEX, STORE)],
    });
    expect(edges).toHaveLength(1);
    expect(edges[0]?.count).toBe(2);
    expect(edges[0]?.nativeRead).toBe(true);
    expect(edges[0]?.label).toBe('2개 · 기본 탐색');
  });

  it('readsFrom possible만 있으면 점선이고, confirmed linksTo와 섞이면 실선이다(기존 규칙)', () => {
    const onlyPossible = aggregate({
      nodes: [tool(CODEX, 'Codex CLI'), baseNode(STORE, 'shared-store', '~/.agents/skills')],
      edges: [edge('readsFrom', CODEX, STORE, 'possible')],
    });
    expect(onlyPossible[0]?.dashed).toBe(true);
    expect(onlyPossible[0]?.confidence).toBe('possible');
    const mixed = aggregate({
      nodes: [tool(CODEX, 'Codex CLI'), baseNode(STORE, 'shared-store', '~/.agents/skills')],
      edges: [edge('readsFrom', CODEX, STORE, 'possible'), edge('linksTo', CODEX, STORE)],
    });
    expect(mixed[0]?.dashed).toBe(false);
    expect(mixed[0]?.confidence).toBe('confirmed');
  });

  it('readsFrom이 없는 기존 쌍은 라벨이 개수뿐이다(회귀 방지)', () => {
    const edges = aggregate({
      nodes: [tool(CODEX, 'Codex CLI'), baseNode(STORE, 'shared-store', '~/.agents/skills')],
      edges: [edge('linksTo', CODEX, STORE), edge('references', CODEX, STORE)],
    });
    expect(edges).toHaveLength(1);
    expect(edges[0]?.count).toBe(2);
    expect(edges[0]?.nativeRead).toBe(false);
    expect(edges[0]?.label).toBe('2개');
  });
});
