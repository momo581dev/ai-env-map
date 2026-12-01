/**
 * 링커 테스트: 같은 id 노드·엣지 병합, dangling 엣지 제거, warningIds
 * 연결, 그리고 정렬에 의한 결정성을 검증한다.
 */
import { describe, expect, it } from 'vitest';
import { link, warningId } from '@ai-env/scanner';
import type { AdapterOutput, SafeFs, ScanContext, ScopedOutput } from '@ai-env/scanner';
import type { Edge, Occurrence, ScanError, SkillNode, ToolId, ToolNode, Warning } from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';

/** link()의 새 시그니처에 맞춰 전역 scope로 감싼다. */
function scoped(output: AdapterOutput): ScopedOutput {
  return { scope: 'global', output };
}

function fakeFs(): SafeFs {
  const denied = { reason: '테스트 스텁에서는 읽지 않는다', code: 'DENIED' as const };
  return {
    async lstat() {
      return null;
    },
    async readText() {
      return { ok: false, error: { ...denied } };
    },
    async readDir() {
      return { ok: false, error: { ...denied } };
    },
    async resolveLink() {
      return { isSymlink: false, broken: false, loop: false };
    },
    async realpath() {
      return null;
    },
    accessLog: [],
  };
}

const ctx: ScanContext = { home: '/fixtures-home/linker', homeReal: '/fixtures-home/linker', fs: fakeFs(), now: () => new Date(0) };

function occ(tool: ToolId, via?: string): Occurrence {
  return { tool, scope: 'global', badge: 'global', via, path: { path: '~/skills/demo', isSymlink: false }, evidence: [] };
}

function makeSkill(realPath: string, occurrences: Occurrence[], warningIds: string[] = []): SkillNode {
  const dirName = realPath.split('/').pop() ?? realPath;
  return {
    id: `skill:${realPath}`,
    kind: 'skill',
    name: dirName,
    realPath,
    dirName,
    hidden: false,
    occurrences,
    warningIds,
  };
}

function makeTool(toolId: ToolId): ToolNode {
  return {
    id: `tool:${toolId}`,
    kind: 'tool',
    name: toolId,
    toolId,
    tier: 1,
    status: 'installed',
    partial: false,
    roots: [],
    counts: {},
    errors: [],
    occurrences: [],
    warningIds: [],
  };
}

function makeEdge(kind: Edge['kind'], from: string, to: string): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence: 'confirmed', evidence: [] };
}

describe('link', () => {
  it('같은 id 노드는 occurrences를 합치고 중복 occurrence는 제거한다', async () => {
    const outA: AdapterOutput = {
      nodes: [makeSkill('~/skills/demo', [occ('claude-code')])],
      edges: [],
      warnings: [],
      errors: [],
    };
    const outB: AdapterOutput = {
      nodes: [makeSkill('~/skills/demo', [occ('codex'), occ('claude-code')])],
      edges: [],
      warnings: [],
      errors: [],
    };

    const linked = await link([scoped(outA), scoped(outB)], ctx);

    expect(linked.nodes).toHaveLength(1);
    const node = linked.nodes[0] as SkillNode;
    expect(node.id).toBe('skill:~/skills/demo');
    expect(node.occurrences.map((o) => o.tool)).toEqual(['claude-code', 'codex']);
  });

  it('from 또는 to가 없는 엣지는 제거한다', async () => {
    const out: AdapterOutput = {
      nodes: [makeTool('claude-code'), makeSkill('~/skills/demo', [occ('claude-code')])],
      edges: [
        makeEdge('references', 'tool:claude-code', 'skill:~/skills/demo'),
        makeEdge('references', 'tool:claude-code', 'skill:~/missing'),
      ],
      warnings: [],
      errors: [],
    };

    const linked = await link([scoped(out)], ctx);

    expect(linked.edges.map((e) => e.id)).toEqual([
      edgeId('references', 'tool:claude-code', 'skill:~/skills/demo'),
    ]);
  });

  it('같은 id 엣지는 evidence를 합친다', async () => {
    const edgeIdValue = edgeId('linksTo', 'tool:claude-code', 'skill:~/skills/demo');
    const outA: AdapterOutput = {
      nodes: [makeTool('claude-code'), makeSkill('~/skills/demo', [occ('claude-code')])],
      edges: [
        {
          ...makeEdge('linksTo', 'tool:claude-code', 'skill:~/skills/demo'),
          evidence: [{ file: '~/.claude/skills/demo', keyPath: 'skills' }],
        },
      ],
      warnings: [],
      errors: [],
    };
    const outB: AdapterOutput = {
      nodes: [makeTool('codex')],
      edges: [
        {
          ...makeEdge('linksTo', 'tool:claude-code', 'skill:~/skills/demo'),
          evidence: [{ file: '~/.codex/skills/demo', keyPath: 'skills' }],
        },
      ],
      warnings: [],
      errors: [],
    };

    const linked = await link([scoped(outA), scoped(outB)], ctx);

    expect(linked.edges).toHaveLength(1);
    expect(linked.edges[0]?.id).toBe(edgeIdValue);
    expect(linked.edges[0]?.evidence.map((e) => e.file)).toEqual(['~/.claude/skills/demo', '~/.codex/skills/demo']);
  });

  it('경고의 nodeIds를 각 노드 warningIds에 연결하고 중복은 제거한다', async () => {
    // 링커는 emitter 기준을 재사용하므로 경고 id는 내용에서 재계산된다.
    const warning: Warning = {
      id: 'skill-duplicate:abc123',
      kind: 'skill-duplicate',
      severity: 'warning',
      message: '같은 이름의 skill이 여러 개다',
      nodeIds: ['skill:~/skills/a', 'skill:~/skills/b'],
      evidence: [],
    };
    const expectedId = warningId(warning);
    const out: AdapterOutput = {
      nodes: [
        makeSkill('~/skills/a', [occ('claude-code')]),
        makeSkill('~/skills/b', [occ('codex')], [expectedId]),
      ],
      edges: [],
      warnings: [warning],
      errors: [],
    };

    const linked = await link([scoped(out)], ctx);

    const nodeA = linked.nodes.find((n) => n.id === 'skill:~/skills/a');
    const nodeB = linked.nodes.find((n) => n.id === 'skill:~/skills/b');
    expect(nodeA?.warningIds).toEqual([expectedId]);
    expect(nodeB?.warningIds).toEqual([expectedId]);
    expect(linked.warnings).toHaveLength(1);
    expect(linked.warnings[0]?.id).toBe(expectedId);
  });

  it('nodes·edges·warnings·errors를 id(errors는 adapter+path+code) 사전순으로 정렬해 결정성을 확보한다', async () => {
    const out1: AdapterOutput = {
      nodes: [makeTool('codex'), makeTool('opencode')],
      edges: [],
      warnings: [],
      errors: [],
    };
    const out2: AdapterOutput = {
      nodes: [makeTool('claude-code')],
      edges: [],
      warnings: [],
      errors: [],
    };

    expect(await link([scoped(out1), scoped(out2)], ctx)).toEqual(await link([scoped(out2), scoped(out1)], ctx));
    expect((await link([scoped(out1), scoped(out2)], ctx)).nodes.map((n) => n.id)).toEqual([
      'tool:claude-code',
      'tool:codex',
      'tool:opencode',
    ]);
  });

  it('errors는 adapter+path+code 기준으로 정렬한다', async () => {
    const errors: ScanError[] = [
      { adapter: 'codex', reason: '파일이 없음', code: 'ENOENT' },
      { adapter: 'claude-code', path: '~/b.json', reason: '파싱 실패', code: 'PARSE' },
      { adapter: 'claude-code', path: '~/a.json', reason: '파싱 실패', code: 'PARSE' },
    ];
    const out: AdapterOutput = { nodes: [], edges: [], warnings: [], errors };

    const linked = await link([scoped(out)], ctx);

    expect(linked.errors.map((e) => `${e.adapter}|${e.path ?? ''}|${e.code}`)).toEqual([
      'claude-code|~/a.json|PARSE',
      'claude-code|~/b.json|PARSE',
      'codex||ENOENT',
    ]);
  });
});
