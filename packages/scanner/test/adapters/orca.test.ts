/**
 * Orca 어댑터 테스트(7단계).
 *
 * - runScan(adapters:[orcaAdapter]) → orch:orca 노드 1개, ToolNode
 *   tool:orca 없음(러너의 orchestrator 예외).
 * - 직접 scan: hookScripts 4개(claude/codex/cursor/antigravity),
 *   hookedBy possible 엣지 4개(tool:claude-code 등 → orch:orca).
 * - 훅 스크립트·다이제스트는 내용을 읽지 않는다(accessLog에 없음,
 *   SECRET_SENTINEL_ORCAHOOK 없음).
 * - ~/.orca가 없으면 미설치 → 출력 노드 0(ToolNode도 없음).
 * 실제 홈은 읽지 않는다(fixtures/orca만).
 */
import { describe, expect, it } from 'vitest';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { OrchestratorNode } from '@ai-env/schema';
import { runScan } from '../../src/runner';
import { orcaAdapter } from '../../src/adapters/orca';
import { makeOrcaCtx, makeOrcaHome } from './helpers/tier2-fixture';

function asOrch(nodes: readonly { kind: string }[]): OrchestratorNode | undefined {
  return nodes.find((n): n is OrchestratorNode => n.kind === 'orchestrator');
}

describe('Orca 어댑터', () => {
  it('runScan: orch:orca 노드 1개, ToolNode tool:orca 없음', async () => {
    const home = await makeOrcaHome();
    const ctx = makeOrcaCtx(home);
    const res = await runScan({ home, adapters: [orcaAdapter], fs: ctx.fs, now: ctx.now });
    expect(res.nodes).toHaveLength(1);
    expect(res.nodes[0]?.id).toBe('orch:orca');
    expect(res.nodes.some((n) => n.kind === 'tool' && n.id === 'tool:orca')).toBe(false);
  });

  it('직접 scan: hookScripts 4개 + hookedBy possible 엣지 4개', async () => {
    const home = await makeOrcaHome();
    const ctx = makeOrcaCtx(home);
    const out = await orcaAdapter.scan(ctx, { kind: 'global' });
    const orch = asOrch(out.nodes);
    expect(orch?.hookScripts.map((h) => h.target).sort()).toEqual(['antigravity', 'claude', 'codex', 'cursor']);
    expect(orch?.hookScripts.every((h) => h.path.path.startsWith('~/.orca/agent-hooks/'))).toBe(true);
    const hooked = out.edges.filter((e) => e.kind === 'hookedBy' && e.confidence === 'possible');
    expect(hooked.map((e) => e.from).sort()).toEqual(['tool:antigravity', 'tool:claude-code', 'tool:codex', 'tool:cursor']);
    expect(hooked.every((e) => e.to === 'orch:orca')).toBe(true);
    expect(hooked[0]?.evidence[0]?.note).toBe('훅 스크립트만 확인됨');
    // I12: 공유 skill 다이제스트 존재 note.
    expect(orch?.occurrences[0]?.evidence.some((e) => e.note === '공유 skill 다이제스트 존재')).toBe(true);
  });

  it('훅 스크립트·다이제스트 내용은 읽지 않는다', async () => {
    const home = await makeOrcaHome();
    const ctx = makeOrcaCtx(home);
    const out = await orcaAdapter.scan(ctx, { kind: 'global' });
    expect(ctx.fs.accessLog.some((p) => p.endsWith('-hook.sh'))).toBe(false);
    expect(ctx.fs.accessLog.some((p) => p.endsWith('.orca-skill-digests'))).toBe(false);
    expect(JSON.stringify(out)).not.toContain('SECRET_SENTINEL_ORCAHOOK');
  });

  it('~/.orca가 없으면 미설치 → 출력 노드 0(ToolNode도 없음)', async () => {
    const home = await makeOrcaHome();
    await rm(join(home, '.orca'), { recursive: true, force: true });
    const res = await runScan({ home, adapters: [orcaAdapter], fs: makeOrcaCtx(home).fs, now: makeOrcaCtx(home).now });
    expect(res.nodes).toHaveLength(0);
    expect(res.nodes.some((n) => n.kind === 'tool' && n.id === 'tool:orca')).toBe(false);
  });
});
