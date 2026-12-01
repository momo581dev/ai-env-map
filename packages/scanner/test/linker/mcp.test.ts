/**
 * 링커 교차 판정 ①: MCP 지문 병합 테스트.
 *
 * - 두 도구의 같은 지문 선언 2개 → 정규 노드 1개(occurrences 2개, aliases).
 * - 기존 contains 엣지는 정규 id로 재지정되고, 같은 id 엣지는 evidence가 합쳐진다.
 * - 같은 이름 다른 지문 → mcp-name-conflict, enabled 병합 3종, 경고 id 결정성.
 */
import { describe, expect, it } from 'vitest';
import { buildMcpDecl, link, mcpFingerprint, mcpFpId } from '@ai-env/scanner';
import type { AdapterOutput, SafeFs, ScanContext, ScopedOutput } from '@ai-env/scanner';
import type { AnyNode, McpServerNode, ToolId, ToolNode } from '@ai-env/schema';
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

const HOME = '/fixtures-home/linker-mcp';
const ctx: ScanContext = { home: HOME, homeReal: HOME, fs: fakeFs(), now: () => new Date(0) };

function decl(owner: ToolId, name: string, file: string, args: string[], enabled?: boolean): McpServerNode {
  return buildMcpDecl(
    { owner, scope: 'global', badge: 'global', name, file, keyPath: `mcpServers.${name}`, command: 'npx', args, ...(enabled !== undefined ? { enabled } : {}) },
    ctx,
  );
}

function fpOf(args: string[]): string {
  return mcpFingerprint({ command: 'npx', args }, ctx, { owner: 'claude-code', scope: 'global', name: 'ctx' });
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

function out(nodes: AnyNode[], edges: AdapterOutput['edges'] = []): ScopedOutput {
  return { scope: 'global', output: { nodes, edges, warnings: [], errors: [] } };
}

describe('링커 MCP 지문 병합', () => {
  it('두 도구의 같은 지문 선언을 mcp:fp:* 하나로 묶고 contains 엣지를 정규 id로 재지정한다', async () => {
    const d1 = decl('claude-code', 'context7', `${HOME}/.claude/settings.json`, ['-y', 'ctx7']);
    const d2 = decl('opencode', 'Context7', `${HOME}/.config/opencode/opencode.json`, ['-y', 'ctx7']);
    const tool = makeTool('claude-code');
    const linked = await link(
      [
        out([tool, d1, d2], [
          { id: edgeId('contains', tool.id, d1.id), kind: 'contains', from: tool.id, to: d1.id, confidence: 'confirmed', evidence: [{ file: '~/.claude/settings.json' }] },
          { id: edgeId('contains', tool.id, d2.id), kind: 'contains', from: tool.id, to: d2.id, confidence: 'confirmed', evidence: [{ file: '~/.config/opencode/opencode.json' }] },
        ]),
      ],
      ctx,
    );

    const canonicalId = mcpFpId(fpOf(['-y', 'ctx7']));
    expect(linked.nodes.filter((n) => n.id.startsWith('mcpdecl:'))).toHaveLength(0);
    const mcp = linked.nodes.find((n) => n.id === canonicalId) as McpServerNode | undefined;
    expect(mcp).toBeDefined();
    expect(mcp?.name).toBe('Context7'); // 사전순 첫 이름
    expect(mcp?.aliases).toEqual(['context7']);
    expect(mcp?.transport).toBe('stdio');
    expect(mcp?.command).toBe('npx'); // 첫 선언 기준
    expect(mcp?.occurrences).toHaveLength(2);
    expect(mcp?.occurrences.map((o) => o.tool)).toEqual(['claude-code', 'opencode']);

    // 재지정된 2개 엣지가 같은 id가 되어 evidence가 합쳐진다.
    expect(linked.edges).toHaveLength(1);
    expect(linked.edges[0]?.id).toBe(edgeId('contains', 'tool:claude-code', canonicalId));
    expect(linked.edges[0]?.to).toBe(canonicalId);
    expect(linked.edges[0]?.evidence.map((e) => e.file)).toEqual(['~/.claude/settings.json', '~/.config/opencode/opencode.json']);
  });

  it('같은 이름이 서로 다른 지문에 있으면 mcp-name-conflict 경고를 1개 남긴다', async () => {
    const linked = await link(
      [
        out([
          decl('claude-code', 'ctx', `${HOME}/a.json`, ['-y', 'a']),
          decl('opencode', 'ctx', `${HOME}/b.json`, ['-y', 'b']),
        ]),
      ],
      ctx,
    );

    expect(linked.warnings).toHaveLength(1);
    const w = linked.warnings[0];
    expect(w?.kind).toBe('mcp-name-conflict');
    expect(w?.severity).toBe('warning');
    expect(w?.message).toBe("MCP 이름 'ctx'이 서로 다른 실행 설정으로 정의되어 있습니다");
    expect(w?.nodeIds).toEqual([mcpFpId(fpOf(['-y', 'a'])), mcpFpId(fpOf(['-y', 'b']))].sort());
    expect([...(w?.evidence ?? [])].map((e) => e.file).sort()).toEqual(['~/a.json', '~/b.json']);
  });

  it('enabled 병합: 하나라도 true면 true, 모두 false면 false, false+미지정이면 undefined', async () => {
    const linked = await link(
      [
        out([
          decl('claude-code', 'a', `${HOME}/a1.json`, ['-y', 'a'], true),
          decl('opencode', 'a2', `${HOME}/a2.json`, ['-y', 'a'], false),
          decl('claude-code', 'b', `${HOME}/b1.json`, ['-y', 'b'], false),
          decl('opencode', 'b2', `${HOME}/b2.json`, ['-y', 'b'], false),
          decl('claude-code', 'c', `${HOME}/c1.json`, ['-y', 'c'], false),
          decl('opencode', 'c2', `${HOME}/c2.json`, ['-y', 'c']),
        ]),
      ],
      ctx,
    );

    const byArgs = (args: string[]): McpServerNode | undefined =>
      linked.nodes.find((n): n is McpServerNode => n.kind === 'mcp-server' && n.id === mcpFpId(fpOf(args)));
    expect(byArgs(['-y', 'a'])?.enabled).toBe(true);
    expect(byArgs(['-y', 'b'])?.enabled).toBe(false);
    expect(byArgs(['-y', 'c'])?.enabled).toBeUndefined();
    expect(linked.warnings).toHaveLength(0); // 이름이 모두 달라 충돌 없음
  });

  it('같은 입력 두 번 실행하면 경고 id도 같다(결정성)', async () => {
    const nodes = [
      decl('claude-code', 'ctx', `${HOME}/a.json`, ['-y', 'a']),
      decl('opencode', 'ctx', `${HOME}/b.json`, ['-y', 'b']),
    ];
    const ids = async () => (await link([out(nodes)], ctx)).warnings.map((w) => w.id);
    expect(await ids()).toEqual(await ids());
    expect(await ids()).toHaveLength(1);
  });
});
