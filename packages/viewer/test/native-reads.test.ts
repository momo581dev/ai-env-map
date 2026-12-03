/**
 * nativeReadsOf 순수 함수 테스트(U5).
 * 입력은 테스트 안에서 만든 작은 가짜 노드·엣지다. 실제 홈·fixtures를 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { edgeId, type AnyNode, type Edge } from '@ai-env/schema';
import { nativeReadsOf } from '../src/graph/nativeReads';

function node(id: string, kind: AnyNode['kind'], name: string): AnyNode {
  return { id, kind, name, occurrences: [], warningIds: [] } as unknown as AnyNode;
}

function edge(kind: Edge['kind'], from: string, to: string, confidence: Edge['confidence'] = 'confirmed', extra: Partial<Edge> = {}): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence, evidence: [], ...extra };
}

const CODEX = 'tool:codex';
const OPENCODE = 'tool:opencode';
const AGENTS = 'store:~/.agents/skills';
const AI = 'store:~/.ai/skills';

describe('nativeReadsOf', () => {
  it('도구 노드에는 reads 행(대상 이름·searchPath), 저장소 노드에는 readBy 행이 나온다', () => {
    const nodes = [
      node(CODEX, 'tool', 'Codex CLI'),
      node(AGENTS, 'shared-store', '~/.agents/skills'),
    ];
    const edges = [edge('readsFrom', CODEX, AGENTS, 'confirmed', { detail: { searchPath: '~/.agents/skills' }, evidence: [{ file: '~/.agents/skills' }] })];
    const reads = nativeReadsOf({ nodes, edges }, CODEX);
    expect(reads).toHaveLength(1);
    expect(reads[0]).toMatchObject({
      direction: 'reads',
      otherId: AGENTS,
      otherName: '~/.agents/skills',
      searchPath: '~/.agents/skills',
      confidence: 'confirmed',
    });
    const readBy = nativeReadsOf({ nodes, edges }, AGENTS);
    expect(readBy).toHaveLength(1);
    expect(readBy[0]).toMatchObject({ direction: 'readBy', otherId: CODEX, otherName: 'Codex CLI' });
    // 관련 없는 노드는 행이 없다.
    expect(nativeReadsOf({ nodes, edges }, 'tool:other')).toHaveLength(0);
  });

  it('detail.searchPath가 없으면 evidence[0].file로 대체하고, 둘 다 없으면 빈 문자열이다', () => {
    const nodes = [
      node(CODEX, 'tool', 'Codex CLI'),
      node(OPENCODE, 'tool', 'opencode'),
      node(AGENTS, 'shared-store', '~/.agents/skills'),
    ];
    const edges = [
      edge('readsFrom', CODEX, AGENTS, 'confirmed'),
      edge('readsFrom', OPENCODE, AGENTS, 'confirmed', { evidence: [{ file: '~/.config/opencode/opencode.jsonc' }] }),
    ];
    const rows = nativeReadsOf({ nodes, edges }, AGENTS);
    expect(rows.find((r) => r.otherId === CODEX)?.searchPath).toBe('');
    expect(rows.find((r) => r.otherId === OPENCODE)?.searchPath).toBe('~/.config/opencode/opencode.jsonc');
    // 대상 노드가 없으면 이름 대신 id를 쓴다.
    const nameless = nativeReadsOf({ nodes: [node(CODEX, 'tool', 'Codex CLI')], edges: [edge('readsFrom', CODEX, 'tool:missing')] }, CODEX);
    expect(nameless[0]).toMatchObject({ otherId: 'tool:missing', otherName: 'tool:missing' });
  });

  it('정렬이 direction → otherId → searchPath 사전순으로 매번 같다', () => {
    const nodes = [
      node(OPENCODE, 'tool', 'opencode'),
      node(CODEX, 'tool', 'Codex CLI'),
      node(AGENTS, 'shared-store', '~/.agents/skills'),
      node(AI, 'shared-store', '~/.ai/skills'),
    ];
    const edges = [
      edge('readsFrom', OPENCODE, AI, 'confirmed', { detail: { searchPath: '~/.ai/skills' } }),
      edge('readsFrom', CODEX, OPENCODE, 'possible'),
      edge('readsFrom', OPENCODE, AGENTS, 'confirmed', { detail: { searchPath: '~/.agents/skills' } }),
    ];
    const first = nativeReadsOf({ nodes, edges }, OPENCODE);
    const second = nativeReadsOf({ nodes, edges }, OPENCODE);
    expect(second.map((r) => [r.direction, r.otherId, r.searchPath])).toEqual(first.map((r) => [r.direction, r.otherId, r.searchPath]));
    // 'readBy' < 'reads'(사전순)이므로 readBy 행이 먼저, 그다음 otherId·searchPath 사전순.
    expect(first.map((r) => [r.direction, r.otherId, r.searchPath])).toEqual([
      ['readBy', CODEX, ''],
      ['reads', AGENTS, '~/.agents/skills'],
      ['reads', AI, '~/.ai/skills'],
    ]);
  });
});
