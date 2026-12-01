/**
 * 링커 교차 판정 ⑤⑥: 프로젝트 겹침(overlay)과 ToolNode.counts 재계산 테스트.
 *
 * - project 출력의 PluginNode.enabled(boolean) + project 계열 배지 → 병합 노드 덮어쓰기.
 *   unknown이면, project 계열 배지가 없으면 덮어쓰지 않고 다른 필드도 건드리지 않는다.
 * - counts는 from=tool id의 contains 엣지 종류별로 세고, plugin → x contains는
 *   세지 않으며 0인 키를 생략하고 Tier 3(`tool:tier3:`)는 유지한다.
 */
import { describe, expect, it } from 'vitest';
import { link } from '@ai-env/scanner';
import type { SafeFs, ScanContext, ScopedOutput } from '@ai-env/scanner';
import type {
  AnyNode, Edge, HookGroupNode, InstructionNode, McpServerNode, ModelProviderNode,
  PluginNode, SkillNode, SubagentNode, ToolId, ToolNode,
} from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';

function fakeFs(): SafeFs {
  const denied = { reason: '테스트 스텁에서는 읽지 않는다', code: 'DENIED' as const };
  return {
    async lstat() { return null; },
    async readText() { return { ok: false, error: { ...denied } }; },
    async readDir() { return { ok: false, error: { ...denied } }; },
    async resolveLink() { return { isSymlink: false, broken: false, loop: false }; },
    async realpath() { return null; },
    accessLog: [],
  };
}

const ctx: ScanContext = { home: '/fixtures-home/overlay', homeReal: '/fixtures-home/overlay', fs: fakeFs(), now: () => new Date(0) };

function scoped(scope: 'global' | 'project', nodes: AnyNode[], edges: Edge[] = []): ScopedOutput {
  return { scope, output: { nodes, edges, warnings: [], errors: [] } };
}

function makeTool(id: ToolId): ToolNode {
  return { id: `tool:${id}`, kind: 'tool', name: id, toolId: id, tier: 1, status: 'installed', partial: false, roots: [], counts: { skills: 99 }, errors: [], occurrences: [], warningIds: [] };
}

function makePlugin(owner: ToolId, key: string, enabled: PluginNode['enabled'], badge: 'global' | 'project-local'): PluginNode {
  return {
    id: `plugin:${owner}:${key}`, kind: 'plugin', name: key, owner, pluginKey: key, enabled,
    manifest: { location: '.claude-plugin' }, otherCachedVersions: [],
    occurrences: [{ tool: owner, scope: badge === 'global' ? 'global' : 'project', badge, path: { path: '~/.claude/plugins/x', isSymlink: false }, evidence: [] }],
    warningIds: [],
  };
}

function skill(id: string): SkillNode {
  return { id, kind: 'skill', name: id, realPath: id.slice(6), dirName: 's', hidden: false, occurrences: [], warningIds: [] };
}

function mcp(id: string): McpServerNode {
  return { id, kind: 'mcp-server', name: id, transport: 'stdio', fingerprint: 'fp', envKeys: [], headerKeys: [], aliases: [], occurrences: [], warningIds: [] };
}

function hook(): HookGroupNode {
  return { id: 'hook:claude-code:global:-:E:0', kind: 'hook-group', name: 'E', owner: 'claude-code', event: 'E', managedBy: 'user', handlerCount: 1, handlerTypes: ['command'], occurrences: [], warningIds: [] };
}

function instr(id: string): InstructionNode {
  return { id, kind: 'instruction', name: id, role: 'claude-md', realPath: id.slice(6), bytes: 1, sha256: 'a', normalizedSha256: 'a', imports: [], occurrences: [], warningIds: [] };
}

function agent(id: string): SubagentNode {
  return { id, kind: 'subagent', name: id, owner: 'claude-code', format: 'markdown', frontmatterKeys: [], occurrences: [], warningIds: [] };
}

function provider(id: string): ModelProviderNode {
  return { id, kind: 'model-provider', name: id, owner: 'claude-code', providerId: id, optionKeys: [], modelIds: [], occurrences: [], warningIds: [] };
}

function contains(from: string, to: string): Edge {
  return { id: edgeId('contains', from, to), kind: 'contains', from, to, confidence: 'confirmed', evidence: [] };
}

describe('링커 프로젝트 겹침(overlay)', () => {
  it('project 출력의 enabled(boolean)로 덮어 쓰고 다른 필드는 유지한다', async () => {
    const g = makePlugin('claude-code', 'p@m', false, 'global');
    g.version = '1.0.0';
    const p = makePlugin('claude-code', 'p@m', true, 'project-local');
    p.version = '9.9.9';
    const linked = await link([scoped('global', [g]), scoped('project', [p])], ctx);
    const merged = linked.nodes.find((n) => n.id === 'plugin:claude-code:p@m') as PluginNode;
    expect(merged.enabled).toBe(true);
    expect(merged.version).toBe('1.0.0');
    expect(merged.occurrences.map((o) => o.badge)).toEqual(['global', 'project-local']);
  });

  it('project 값이 unknown이거나 project 계열 배지가 없으면 덮어쓰지 않는다', async () => {
    const g = makePlugin('claude-code', 'a@m', false, 'global');
    const unknown = makePlugin('claude-code', 'a@m', 'unknown', 'project-local');
    const gB = makePlugin('claude-code', 'b@m', false, 'global');
    const noBadge = makePlugin('claude-code', 'b@m', true, 'global');
    const linked = await link([scoped('global', [g, gB]), scoped('project', [unknown, noBadge])], ctx);
    const a = linked.nodes.find((n) => n.id === 'plugin:claude-code:a@m') as PluginNode;
    const b = linked.nodes.find((n) => n.id === 'plugin:claude-code:b@m') as PluginNode;
    expect(a.enabled).toBe(false);
    expect(b.enabled).toBe(false);
  });
});

describe('링커 ToolNode.counts 재계산', () => {
  it('contains 대상 종류별로 세고 plugin → x contains는 세지 않는다', async () => {
    const t = makeTool('claude-code');
    const t2 = makeTool('codex');
    const t3 = { ...makeTool('tier3:foo') };
    const nodes: AnyNode[] = [t, t2, t3, skill('skill:~/a'), skill('skill:~/b'), mcp('mcp:fp:x'), makePlugin('claude-code', 'p@m', true, 'global'), hook(), instr('instr:~/c.md'), agent('agent:claude-code:global:-:s'), provider('provider:claude-code:prov')];
    const edges = [
      contains(t.id, 'skill:~/a'), contains(t.id, 'mcp:fp:x'), contains(t.id, 'plugin:claude-code:p@m'),
      contains(t.id, 'hook:claude-code:global:-:E:0'), contains(t.id, 'instr:~/c.md'),
      contains(t.id, 'agent:claude-code:global:-:s'), contains(t.id, 'provider:claude-code:prov'),
      contains('plugin:claude-code:p@m', 'skill:~/b'),
    ];
    const linked = await link([scoped('global', nodes, edges)], ctx);
    expect((linked.nodes.find((n) => n.id === t.id) as ToolNode).counts).toEqual({
      subagents: 1, skills: 1, mcp: 1, plugins: 1, hooks: 1, instructions: 1, models: 1,
    });
    expect((linked.nodes.find((n) => n.id === t2.id) as ToolNode).counts).toEqual({});
    expect((linked.nodes.find((n) => n.id === t3.id) as ToolNode).counts).toEqual({ skills: 99 });
  });
});
