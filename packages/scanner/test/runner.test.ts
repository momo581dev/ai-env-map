/**
 * 러너 테스트. 가짜 어댑터 3개(정상/예외/무한 대기)로 격리 동작을 확인하고,
 * 프로젝트 범위·미설치·시각 주입·최종 안전장치(경계 포함)를 검증한다.
 * 실제 홈은 읽지 않고 SafeFs 스텁만 쓴다.
 */
import { describe, expect, it } from 'vitest';
import { emptyOutput, runScan, stubAdapter, toolNodeId } from '@ai-env/scanner';
import type { Adapter, AdapterOutput, SafeFs, ScanScope } from '@ai-env/scanner';
import type { SkillNode, ToolId, ToolNode } from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';

/** 파일을 실제로 읽지 않는 SafeFs 스텁. */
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

interface OkAdapter {
  adapter: Adapter;
  scopes: ScanScope[];
}

/** 정상 어댑터: ToolNode + skill 노드 1개 + contains 엣지를 내보낸다. */
function makeOkAdapter(id: ToolId, home: string, supportsProjectScope = true): OkAdapter {
  const scopes: ScanScope[] = [];
  const skillNode: SkillNode = {
    id: 'skill:~/skills/demo',
    kind: 'skill',
    name: 'demo',
    realPath: '~/skills/demo',
    dirName: 'demo',
    hidden: false,
    occurrences: [
      {
        tool: id,
        scope: 'global',
        badge: 'global',
        path: { path: '~/skills/demo', isSymlink: false },
        evidence: [],
      },
    ],
    warningIds: [],
  };
  const adapter: Adapter = {
    id,
    tier: 1,
    displayName: id,
    supportsProjectScope,
    async detect() {
      return { installed: true, roots: [`${home}/.fake`] };
    },
    async scan(_ctx, scope) {
      scopes.push(scope);
      const toolNode: ToolNode = {
        id: toolNodeId(id),
        kind: 'tool',
        name: id,
        toolId: id,
        tier: 1,
        status: 'installed',
        partial: false,
        roots: ['~/.fake'],
        counts: { skills: 1 },
        errors: [],
        occurrences: [],
        warningIds: [],
      };
      const out: AdapterOutput = {
        nodes: [toolNode, skillNode],
        edges: [
          {
            id: edgeId('contains', toolNodeId(id), skillNode.id),
            kind: 'contains',
            from: toolNodeId(id),
            to: skillNode.id,
            confidence: 'confirmed',
            evidence: [],
          },
        ],
        warnings: [],
        errors: [],
      };
      return out;
    },
  };
  return { adapter, scopes };
}

describe('runScan', () => {
  it('정상 어댑터 결과는 유지되고 예외·타임아웃 어댑터는 오류로 격리된다', async () => {
    const home = '/fixtures-home/isolation';
    const ok = makeOkAdapter('claude-code', home);
    const throwing: Adapter = {
      id: 'opencode',
      tier: 1,
      displayName: 'opencode',
      supportsProjectScope: true,
      async detect() {
        throw new Error('SECRET_SENTINEL_THROW');
      },
      async scan() {
        return emptyOutput();
      },
    };
    const hanging: Adapter = {
      id: 'codex',
      tier: 1,
      displayName: 'Codex CLI',
      supportsProjectScope: true,
      async detect() {
        return { installed: true, roots: [`${home}/.codex`] };
      },
      async scan() {
        return new Promise<AdapterOutput>(() => {});
      },
    };

    const result = await runScan({
      home,
      adapters: [ok.adapter, throwing, hanging],
      timeoutMs: 50,
      now: () => new Date(0),
      fs: fakeFs(),
    });

    const nodes = new Map(result.nodes.map((n) => [n.id, n]));
    const okTool = nodes.get('tool:claude-code') as ToolNode;
    expect(okTool.status).toBe('installed');
    expect(okTool.counts).toEqual({ skills: 1 });
    expect(nodes.has('skill:~/skills/demo')).toBe(true);
    expect(result.edges.map((e) => e.id)).toEqual([
      edgeId('contains', 'tool:claude-code', 'skill:~/skills/demo'),
    ]);

    const errTool = nodes.get('tool:opencode') as ToolNode;
    expect(errTool.status).toBe('error');
    expect(errTool.partial).toBe(true);
    expect(errTool.errors).toHaveLength(1);
    expect(errTool.errors[0]?.code).toBe('UNKNOWN');
    expect(errTool.errors[0]?.reason).toBe('어댑터 실행 중 오류가 발생했습니다');
    expect(errTool.roots).toEqual([]);

    const timeoutTool = nodes.get('tool:codex') as ToolNode;
    expect(timeoutTool.status).toBe('error');
    expect(timeoutTool.errors).toHaveLength(1);
    expect(timeoutTool.errors[0]?.code).toBe('TIMEOUT');
    expect(timeoutTool.errors[0]?.reason).toBe('어댑터 실행 시간이 초과되었습니다');
    expect(timeoutTool.roots).toEqual(['~/.codex']);

    // fakeFs는 readDir를 항상 거부하므로 tier3 detectAll 실패가 tier3:unknown으로 한 개 더 남는다.
    expect(result.errors.map((e) => e.code).sort()).toEqual(['TIMEOUT', 'UNKNOWN', 'UNKNOWN']);
    expect(result.stats).toEqual({
      tools: { installed: 1, notInstalled: 0, error: 2 },
      nodes: 4,
      edges: 1,
      warnings: 0,
    });
    expect(result.generatedAt).toBe('1970-01-01T00:00:00.000Z');
    // 예외 메시지·스택은 어디에도 남지 않는다.
    expect(JSON.stringify(result)).not.toContain('SECRET_SENTINEL_THROW');
  });

  it('project 지정 시 supportsProjectScope 어댑터만 프로젝트 범위를 한 번 더 돌린다', async () => {
    const home = '/fixtures-home/scope';
    const withProject = makeOkAdapter('claude-code', home, true);
    const withoutProject = makeOkAdapter('opencode', home, false);

    const result = await runScan({
      home,
      project: '/fixtures-home/scope-proj',
      adapters: [withProject.adapter, withoutProject.adapter],
      timeoutMs: 1000,
      fs: fakeFs(),
    });

    expect(withProject.scopes).toEqual([{ kind: 'global' }, { kind: 'project', projectPath: '/fixtures-home/scope-proj' }]);
    expect(withoutProject.scopes).toEqual([{ kind: 'global' }]);
    expect(result.scope).toEqual({ kind: 'project', path: '/fixtures-home/scope-proj' });
  });

  it('detect가 installed:false면 미설치 ToolNode 하나만 남긴다', async () => {
    const result = await runScan({
      home: '/fixtures-home/ni',
      adapters: [stubAdapter('claude-code', 1, 'Claude Code')],
      timeoutMs: 1000,
      fs: fakeFs(),
    });

    expect(result.nodes).toHaveLength(1);
    const node = result.nodes[0] as ToolNode;
    expect(node.id).toBe('tool:claude-code');
    expect(node.status).toBe('not-installed');
    expect(node.partial).toBe(false);
    expect(node.roots).toEqual([]);
    expect(node.counts).toEqual({});
    expect(node.errors).toEqual([]);
    expect(result.edges).toEqual([]);
    expect(result.stats.tools).toEqual({ installed: 0, notInstalled: 1, error: 0 });
  });

  it('now를 주입하면 generatedAt이 고정된다', async () => {
    const result = await runScan({
      home: '/fixtures-home/clock',
      adapters: [],
      now: () => new Date(Date.UTC(2026, 0, 2, 3, 4, 5)),
      fs: fakeFs(),
    });
    expect(result.generatedAt).toBe('2026-01-02T03:04:05.000Z');
  });

  it('어댑터가 홈 절대경로가 든 description을 내보내도 결과에 홈 절대경로가 없다', async () => {
    const home = '/Users/scanner-tester';
    const leaky: Adapter = {
      id: 'claude-code',
      tier: 1,
      displayName: 'Claude Code',
      supportsProjectScope: true,
      async detect() {
        return { installed: true, roots: [] };
      },
      async scan() {
        const toolNode: ToolNode = {
          id: toolNodeId('claude-code'),
          kind: 'tool',
          name: 'Claude Code',
          toolId: 'claude-code',
          tier: 1,
          status: 'installed',
          partial: false,
          roots: [],
          counts: {},
          errors: [],
          occurrences: [],
          warningIds: [],
          description: `설정 위치: ${home}/settings.json 및 ${home}`,
        };
        return { nodes: [toolNode], edges: [], warnings: [], errors: [] };
      },
    };

    const result = await runScan({ home, adapters: [leaky], timeoutMs: 1000, fs: fakeFs() });
    const node = result.nodes[0] as ToolNode;
    expect(node.description).toBe('설정 위치: ~/settings.json 및 ~');
    expect(JSON.stringify(result)).not.toContain(home);
  });

  it('home이 /Users/ab일 때 /Users/abc/x는 치환하지 않는다(경계)', async () => {
    const home = '/Users/ab';
    const boundary: Adapter = {
      id: 'claude-code',
      tier: 1,
      displayName: 'Claude Code',
      supportsProjectScope: true,
      async detect() {
        return { installed: true, roots: [] };
      },
      async scan() {
        const toolNode: ToolNode = {
          id: toolNodeId('claude-code'),
          kind: 'tool',
          name: 'Claude Code',
          toolId: 'claude-code',
          tier: 1,
          status: 'installed',
          partial: false,
          roots: [],
          counts: {},
          errors: [],
          occurrences: [],
          warningIds: [],
          description: `${home}/settings.json 과 /Users/abc/x 와 /Users/abcd`,
        };
        return { nodes: [toolNode], edges: [], warnings: [], errors: [] };
      },
    };

    const result = await runScan({ home, adapters: [boundary], timeoutMs: 1000, fs: fakeFs() });
    const node = result.nodes[0] as ToolNode;
    expect(node.description).toBe('~/settings.json 과 /Users/abc/x 와 /Users/abcd');
    expect(JSON.stringify(result)).toContain('/Users/abc/x');
  });
});
