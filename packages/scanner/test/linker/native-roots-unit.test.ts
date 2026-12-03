/**
 * 기본 skill 탐색 경로(readsFrom) 링커 단위 테스트.
 * 가짜 SafeFs와 직접 만든 LinkerState로 판정 규칙만 좁게 검증한다.
 */
import { describe, expect, it } from 'vitest';
import { NATIVE_SKILL_ROOTS } from '@ai-env/scanner';
import { linkNativeSkillRoots } from '../../src/linker/native-roots';
import type { FsStat, SafeFs, ScanContext } from '@ai-env/scanner';
import type { LinkerState } from '../../src/linker/state';
import type { NativeSkillRoot } from '../../src/core/native-skill-roots';
import type { AnyNode, Edge, SharedStoreNode, ToolNode } from '@ai-env/schema';

type LstatTable = Record<string, FsStat | null>;

/** lstat 결과를 경로별로 주입하는 SafeFs 스텁. 나머지 읽기는 전부 거부한다. */
function fakeFs(lstat: LstatTable = {}): SafeFs {
  const denied = { reason: '테스트 스텁에서는 읽지 않는다', code: 'DENIED' as const };
  return {
    async lstat(p: string) {
      return p in lstat ? lstat[p]! : null;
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

const ctx: ScanContext = {
  home: '/fixtures-home/native-roots',
  homeReal: '/fixtures-home/native-roots',
  fs: fakeFs(),
  now: () => new Date(0),
};

const DIR: FsStat = { isFile: false, isDirectory: true, isSymlink: false, size: 0 };

function toolNode(toolId: ToolNode['toolId'], status: ToolNode['status'] = 'installed'): ToolNode {
  return { id: `tool:${toolId}`, kind: 'tool', name: toolId, toolId, tier: 1, status, partial: false, roots: [], counts: {}, errors: [], occurrences: [], warningIds: [] };
}

function storeNode(rootPath: string, storeKind: SharedStoreNode['storeKind']): SharedStoreNode {
  return { id: `store:${rootPath}`, kind: 'shared-store', name: rootPath, storeKind, root: { path: rootPath, isSymlink: false }, occurrences: [], warningIds: [] };
}

function newState(nodes: AnyNode[], edges: Edge[] = []): LinkerState {
  return {
    nodes: new Map(nodes.map((n) => [n.id, n])),
    edges: new Map(edges.map((e) => [e.id, e])),
    warnings: [],
  };
}

function storeRoot(): NativeSkillRoot {
  return { tool: 'opencode', rel: '.agents/skills', target: { kind: 'shared-store' }, confidence: 'confirmed', source: '문서' };
}

describe('linkNativeSkillRoots', () => {
  it('도구 status가 error이면 엣지를 만들지 않는다', async () => {
    const state = newState([toolNode('opencode', 'error'), storeNode('~/.agents/skills', 'skills')]);
    await linkNativeSkillRoots(state, ctx, NATIVE_SKILL_ROOTS);
    expect(state.edges.size).toBe(0);
  });

  it('같은 store를 가리키는 항목 2개는 엣지 1개로 evidence를 합치고 높은 confidence를 유지한다', async () => {
    const roots: NativeSkillRoot[] = [
      { ...storeRoot(), confidence: 'possible' },
      { ...storeRoot(), confidence: 'confirmed' },
    ];
    const state = newState([toolNode('opencode'), storeNode('~/.agents/skills', 'skills')]);
    await linkNativeSkillRoots(state, ctx, roots);

    expect(state.edges.size).toBe(1);
    const edge = state.edges.get('readsFrom:tool:opencode->store:~/.agents/skills');
    expect(edge?.confidence).toBe('confirmed');
    expect(edge?.evidence).toEqual([{ file: '~/.agents/skills', note: '기본 탐색 경로(공식 문서 기준)' }]);
  });

  it('기존 엣지가 있으면 evidence를 합친다', async () => {
    const state = newState([toolNode('opencode'), storeNode('~/.agents/skills', 'skills')], [
      { id: 'readsFrom:tool:opencode->store:~/.agents/skills', kind: 'readsFrom', from: 'tool:opencode', to: 'store:~/.agents/skills', confidence: 'possible', evidence: [{ file: '~/.agents/skills', keyPath: 'links' }], detail: {} },
    ]);
    await linkNativeSkillRoots(state, ctx, [storeRoot()]);

    const edge = state.edges.get('readsFrom:tool:opencode->store:~/.agents/skills');
    expect(edge?.evidence).toHaveLength(2);
    expect(edge?.confidence).toBe('confirmed');
  });

  it('tool 대상에서 lstat이 null이면 엣지가 없고 디렉터면 엣지가 1개다', async () => {
    const root: NativeSkillRoot = { tool: 'opencode', rel: '.claude/skills', target: { kind: 'tool', toolId: 'claude-code' }, confidence: 'possible', source: '문서' };
    const nodes = [toolNode('opencode'), toolNode('claude-code')];

    const absent = newState(nodes);
    await linkNativeSkillRoots(absent, { ...ctx, fs: fakeFs() }, [root]);
    expect(absent.edges.size).toBe(0);

    const present = newState(nodes);
    await linkNativeSkillRoots(present, { ...ctx, fs: fakeFs({ '/fixtures-home/native-roots/.claude/skills': DIR }) }, [root]);
    expect(present.edges.size).toBe(1);
    const edge = present.edges.get('readsFrom:tool:opencode->tool:claude-code');
    expect(edge?.detail).toEqual({ searchPath: '~/.claude/skills' });
  });

  it('storeKind가 instructions인 store(~/.ai)와는 매칭하지 않는다', async () => {
    const root: NativeSkillRoot = { tool: 'codex', rel: '.ai', target: { kind: 'shared-store' }, confidence: 'confirmed', source: '문서' };
    const state = newState([toolNode('codex'), storeNode('~/.ai', 'instructions')]);
    await linkNativeSkillRoots(state, ctx, [root]);
    expect(state.edges.size).toBe(0);
  });
});
