/**
 * 리뷰 H4 링커 MCP 병합 테스트.
 *
 * - transport 'unknown' 선언은 지문 병합 그룹에서 제외된다. 노드는 그대로
 *   남지만 id가 mcp:fp:<고유지문>으로 바뀌고, 엣지도 정규 id로 재계산된다.
 * - 이름 충돌 판정에서도 unknown 선언은 제외된다(같은 이름이어도 경고 없음).
 * - 반대로 같은 지문의 stdio 선언은 기존처럼 정규 노드 하나로 묶인다.
 */
import { describe, expect, it } from 'vitest';
import { buildMcpDecl, link } from '@ai-env/scanner';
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

const HOME = '/fixtures-home/linker-mcp2';
const ctx: ScanContext = { home: HOME, homeReal: HOME, fs: fakeFs(), now: () => new Date(0) };

/** 선언 노드. command를 주지 않으면 transport unknown이 된다. */
function decl(owner: ToolId, name: string, file: string, command?: string): McpServerNode {
  return buildMcpDecl(
    {
      owner, scope: 'global', badge: 'global', name, file, keyPath: `mcpServers.${name}`,
      ...(command !== undefined ? { command } : {}),
    },
    ctx,
  );
}

function makeTool(toolId: ToolId): ToolNode {
  return {
    id: `tool:${toolId}`, kind: 'tool', name: toolId, toolId, tier: 1,
    status: 'installed', partial: false, roots: [], counts: {}, errors: [],
    occurrences: [], warningIds: [],
  };
}

function out(nodes: AnyNode[], edges: AdapterOutput['edges'] = []): ScopedOutput {
  return { scope: 'global', output: { nodes, edges, warnings: [], errors: [] } };
}

describe('링커 unknown 지문 선언(리뷰 H4)', () => {
  it('unknown 선언 2개는 병합되지 않고 id만 mcp:fp:*로 바뀐다', async () => {
    const d1 = decl('cursor', 'a', `${HOME}/mcp.json`);
    const d2 = decl('cursor', 'b', `${HOME}/mcp.json`);
    const tool = makeTool('cursor');
    const linked = await link(
      [out([tool, d1, d2], [
        { id: edgeId('contains', tool.id, d1.id), kind: 'contains', from: tool.id, to: d1.id, confidence: 'confirmed', evidence: [{ file: '~/mcp.json' }] },
        { id: edgeId('contains', tool.id, d2.id), kind: 'contains', from: tool.id, to: d2.id, confidence: 'confirmed', evidence: [{ file: '~/mcp.json' }] },
      ])],
      ctx,
    );
    expect(linked.nodes.filter((n) => n.id.startsWith('mcpdecl:'))).toHaveLength(0);
    const canonical = linked.nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(canonical.map((n) => n.id).sort()).toEqual(
      [d1.fingerprint, d2.fingerprint].map((fp) => `mcp:fp:${fp}`).sort(),
    );
    expect(canonical.map((n) => n.transport)).toEqual(['unknown', 'unknown']);
    // 엣지는 정규 id로 재계산돼 살아 있고, 서로 다른 노드를 가리킨다.
    const contains = linked.edges.filter((e) => e.kind === 'contains');
    expect(contains).toHaveLength(2);
    expect(new Set(contains.map((e) => e.to)).size).toBe(2);
  });

  it('같은 이름의 unknown 선언이 여러 개여도 name-conflict 경고가 없다', async () => {
    const linked = await link(
      [out([
        makeTool('cursor'),
        decl('cursor', 'same', `${HOME}/a.json`),
        decl('gemini', 'same', `${HOME}/b.json`),
      ])],
      ctx,
    );
    expect(linked.warnings).toHaveLength(0);
    expect(linked.nodes.filter((n) => n.kind === 'mcp-server')).toHaveLength(2);
  });

  it('stdio 선언은 기존처럼 같은 지문 정규 노드 하나로 묶인다', async () => {
    const d1 = decl('claude-code', 'ctx', `${HOME}/a.json`, 'npx');
    const d2 = decl('opencode', 'ctx', `${HOME}/b.json`, 'npx');
    const linked = await link([out([makeTool('claude-code'), d1, d2])], ctx);
    const canonical = linked.nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(canonical).toHaveLength(1);
    expect(canonical[0]?.id).toBe(`mcp:fp:${d1.fingerprint}`);
    expect(canonical[0]?.occurrences).toHaveLength(2);
    // stdio끼리 같은 이름·다른 지문이면 여전히 name-conflict다.
    const d3 = decl('opencode', 'ctx', `${HOME}/c.json`, 'node');
    const linked2 = await link([out([makeTool('claude-code'), d1, d3])], ctx);
    expect(linked2.warnings.some((w) => w.kind === 'mcp-name-conflict')).toBe(true);
  });
});
