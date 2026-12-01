/**
 * 링커 교차 판정 ④: Orca 관계 정리 테스트.
 *
 * - orch:orca 노드 부재 → → orch:orca 엣지 전부 제거.
 * - 같은 도구의 confirmed가 있으면 그 도구의 tool → orca possible/inferred 제거
 *   (confirmed가 hook-group에서 나와도 귀속 도구는 동일하게 처리).
 * - possible의 from 도구가 installed가 아니면(또는 노드 부재) 제거.
 */
import { describe, expect, it } from 'vitest';
import { link } from '@ai-env/scanner';
import type { SafeFs, ScanContext, ScopedOutput } from '@ai-env/scanner';
import type { AnyNode, Edge, HookGroupNode, OrchestratorNode, ToolId, ToolNode } from '@ai-env/schema';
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

const ctx: ScanContext = { home: '/fixtures-home/orca', homeReal: '/fixtures-home/orca', fs: fakeFs(), now: () => new Date(0) };

const ORCH = 'orch:orca';

function orch(): OrchestratorNode {
  return { id: ORCH, kind: 'orchestrator', name: 'Orca', orchestratorId: 'orca', hookScripts: [], occurrences: [], warningIds: [] };
}

function tool(id: ToolId, status: ToolNode['status']): ToolNode {
  return { id: `tool:${id}`, kind: 'tool', name: id, toolId: id, tier: 1, status, partial: false, roots: [], counts: {}, errors: [], occurrences: [], warningIds: [] };
}

function hook(toolId: ToolId): HookGroupNode {
  return {
    id: `hook:${toolId}:global:-:PostToolBatch:0`,
    kind: 'hook-group',
    name: 'PostToolBatch',
    owner: toolId,
    event: 'PostToolBatch',
    managedBy: 'orca',
    handlerCount: 1,
    handlerTypes: ['command'],
    occurrences: [],
    warningIds: [],
  };
}

function hookedBy(from: string, to: string, confidence: 'confirmed' | 'possible' | 'inferred'): Edge {
  return { id: edgeId('hookedBy', from, to), kind: 'hookedBy', from, to, confidence, evidence: [] };
}

function scoped(nodes: AnyNode[], edges: Edge[]): ScopedOutput {
  return { scope: 'global', output: { nodes, edges, warnings: [], errors: [] } };
}

describe('링커 Orca 관계 정리', () => {
  it('orch:orca 노드가 없으면 → orch:orca 엣지를 모두 제거한다', async () => {
    const linked = await link([scoped([tool('claude-code', 'installed')], [hookedBy('tool:claude-code', ORCH, 'possible')])], ctx);
    expect(linked.edges).toEqual([]);
  });

  it('hook-group의 confirmed가 있으면 같은 도구의 tool → orca possible을 제거한다', async () => {
    const h = hook('claude-code');
    const linked = await link(
      [
        scoped(
          [tool('claude-code', 'installed'), tool('opencode', 'installed'), orch(), h],
          [
            hookedBy(h.id, ORCH, 'confirmed'),
            hookedBy('tool:claude-code', ORCH, 'possible'),
            hookedBy('tool:opencode', ORCH, 'possible'),
          ],
        ),
      ],
      ctx,
    );
    const ids = linked.edges.map((e) => e.id);
    expect(ids).toContain(edgeId('hookedBy', h.id, ORCH));
    expect(ids).toContain(edgeId('hookedBy', 'tool:opencode', ORCH));
    expect(ids).not.toContain(edgeId('hookedBy', 'tool:claude-code', ORCH));
  });

  it('tool에서 나온 confirmed도 같은 도구의 possible/inferred를 제거한다', async () => {
    const linked = await link(
      [
        scoped([tool('codex', 'installed'), orch()], [
          hookedBy('tool:codex', ORCH, 'confirmed'),
          hookedBy('tool:codex', ORCH, 'possible'),
        ]),
      ],
      ctx,
    );
    expect(linked.edges.map((e) => e.confidence)).toEqual(['confirmed']);
  });

  it('possible의 from 도구가 installed가 아니면 제거한다(노드 부재 포함)', async () => {
    const linked = await link(
      [
        scoped(
          [tool('claude-code', 'installed'), tool('cursor', 'not-installed'), orch()],
          [
            hookedBy('tool:claude-code', ORCH, 'possible'),
            hookedBy('tool:cursor', ORCH, 'possible'),
            hookedBy('tool:codex', ORCH, 'possible'),
          ],
        ),
      ],
      ctx,
    );
    expect(linked.edges.map((e) => e.from)).toEqual(['tool:claude-code']);
  });
});
