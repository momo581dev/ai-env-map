/**
 * 리뷰 M4·M5 통합 테스트.
 *
 * - M4: claude-code 쪽 symlink skill(~/.claude/skills/s1 → ../../.agents/skills/s1)과
 *   공유 저장소 스캐너(lock 있음)를 함께 실행하면 skill:~/.agents/skills/s1
 *   노드에 lock이 존재한다. 두 출력을 넣는 순서를 바꿔도 같은 결과다.
 * - M5: claude-code agent 본문의 `--agent orca`는 invokes → orch:orca 엣지가
 *   된다(도구 카드 tool:orca가 아니라 오케스트레이터 카드로 연결).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Edge, SkillNode, SubagentNode } from '@ai-env/schema';
import { link, runScan, sharedScanners } from '@ai-env/scanner';
import type { AdapterOutput, ScanContext, ScopedOutput } from '@ai-env/scanner';
import { claudeCodeAdapter } from '../../src/adapters/claude-code';
import { orcaAdapter } from '../../src/adapters/orca';
import { createSafeFs } from '../../src/core/safe-fs';

// test/integration/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');
const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

const LOCK = {
  version: 3,
  skills: { s1: { source: 'github', sourceType: 'github', sourceUrl: 'https://github.example.invalid/x', updatedAt: '2026-01-01' } },
};

/** s1 skill(실체) + claude symlink + lockfile이 있는 tmp 홈을 만든다. */
async function makeHome(withOrcaDir: boolean): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `review2-${randomUUID()}-`));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');
  await mkdir(join(home, '.claude', 'skills'), { recursive: true });
  await mkdir(join(home, '.agents'), { recursive: true });
  await mkdir(join(home, '.agents', 'skills', 's1'), { recursive: true });
  await writeFile(join(home, '.agents', 'skills', 's1', 'SKILL.md'), '---\nname: s1\ndescription: 공유 skill\n---\n본문', 'utf8');
  await writeFile(join(home, '.agents', '.skill-lock.json'), JSON.stringify(LOCK), 'utf8');
  await symlink('../../.agents/skills/s1', join(home, '.claude', 'skills', 's1'));
  if (withOrcaDir) {
    await writeFile(join(home, '.claude', 'settings.json'), '{}', 'utf8');
  }
  return home;
}

function makeCtx(home: string): ScanContext {
  return { home, homeReal: realpathSync(home), fs: createSafeFs(), now: () => new Date('2026-01-01T00:00:00Z') };
}

function scoped(scope: 'global' | 'project', output: AdapterOutput): ScopedOutput {
  return { scope, output };
}

async function outputsFor(home: string): Promise<{ claude: AdapterOutput; shared: AdapterOutput }> {
  const ctx = makeCtx(home);
  return {
    claude: await claudeCodeAdapter.scan(ctx, { kind: 'global' }),
    shared: await sharedScanners[0]!(ctx, { kind: 'global' }),
  };
}

describe('병합 시 선택 필드 채우기(리뷰 M4)', () => {
  let home: string;

  beforeAll(async () => {
    home = await makeHome(false);
  });

  it('claude 출력 먼저 → shared 출력이 lock을 채운다', async () => {
    const { claude, shared } = await outputsFor(home);
    const linked = await link([scoped('global', claude), scoped('global', shared)], makeCtx(home));
    const skill = linked.nodes.find((n): n is SkillNode => n.id === 'skill:~/.agents/skills/s1');
    expect(skill).toBeDefined();
    expect(skill?.lock).toEqual({ source: 'github', sourceType: 'github', sourceUrl: 'https://github.example.invalid/x', updatedAt: '2026-01-01' });
    // occurrence는 claude(symlink)와 shared가 합쳐진다.
    expect(skill?.occurrences.length).toBeGreaterThanOrEqual(2);
  });

  it('shared 출력 먼저 → claude 출력이 나중이어도 lock은 유지된다', async () => {
    const { claude, shared } = await outputsFor(home);
    const linked = await link([scoped('global', shared), scoped('global', claude)], makeCtx(home));
    const skill = linked.nodes.find((n): n is SkillNode => n.id === 'skill:~/.agents/skills/s1');
    expect(skill?.lock).toEqual({ source: 'github', sourceType: 'github', sourceUrl: 'https://github.example.invalid/x', updatedAt: '2026-01-01' });
  });
});

describe('orca 호출 추정 대상(리뷰 M5)', () => {
  it('본문 --agent orca → invokes → orch:orca 엣지가 최종 결과에 있다', async () => {
    const home = await makeHome(true);
    // Orca 설치 흔적(orch:orca 노드가 링커에서 살아남으려면 필요하다).
    await mkdir(join(home, '.orca', 'agent-hooks'), { recursive: true });
    // 본문에 orca 호출 패턴이 있는 claude-code agent.
    await mkdir(join(home, '.claude', 'agents'), { recursive: true });
    await writeFile(
      join(home, '.claude', 'agents', 'caller.md'),
      '---\nname: caller\ndescription: orca 호출\n---\n- 서브 작업은 claude --agent orca 로 넘긴다.\n',
      'utf8',
    );
    const result = await runScan({ home, adapters: [claudeCodeAdapter, orcaAdapter] });
    const agent = result.nodes.find((n): n is SubagentNode => n.kind === 'subagent' && n.name === 'caller');
    expect(agent).toBeDefined();
    const edges = result.edges.filter(
      (e: Edge) => e.kind === 'invokes' && e.from === agent?.id,
    );
    expect(edges).toHaveLength(1);
    expect(edges[0]?.to).toBe('orch:orca');
    expect(edges[0]?.confidence).toBe('inferred');
    // tool:orca 같은 도구 카드로 잘못 연결되지 않았다.
    expect(result.nodes.some((n) => n.id === 'tool:orca')).toBe(false);
  });
});
