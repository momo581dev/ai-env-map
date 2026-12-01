/**
 * Codex 프로젝트 후보·프로젝트 스코프(6단계).
 *
 * - listProjectCandidates: config.toml `[projects."<경로>"]` trust_level
 *   (sources 'codex-trust', 경로 정렬, `.claude.json` 없어도 동작).
 * - Claude 후보와 같은 경로는 하나로 합쳐 sources를 모은다.
 * - project scope: `<p>/AGENTS.md`만(badge project).
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { InstructionNode } from '@ai-env/schema';
import { codexAdapter } from '../../src/adapters/codex';
import { listProjectCandidates } from '../../src/projects';
import { makeCodexCtx, makeCodexHome } from './helpers/codex-fixture';

const TOOL_ID = 'tool:codex';

describe('프로젝트 후보(codex trust)', () => {
  it('[projects] 키: demo trusted·gone untrusted·경로 정렬', async () => {
    const home = await makeCodexHome();
    const candidates = await listProjectCandidates({ home });
    expect(candidates).toEqual([
      { path: '~/projects/demo', exists: true, sources: ['codex-trust'], trustLevel: 'trusted' },
      { path: '~/projects/gone', exists: false, sources: ['codex-trust'], trustLevel: 'untrusted' },
    ]);
  });

  it('claude.json과의 병합: 같은 경로 하나로, sources 둘 다', async () => {
    const home = await makeCodexHome();
    await writeFile(join(home, '.claude.json'), JSON.stringify({ projects: { [join(home, 'projects', 'demo')]: {} } }), 'utf8');
    const candidates = await listProjectCandidates({ home });
    expect(candidates).toHaveLength(2);
    const demo = candidates.find((c) => c.path === '~/projects/demo');
    expect(demo?.sources).toEqual(['claude-json', 'codex-trust']);
    expect(demo?.trustLevel).toBe('trusted');
    expect(demo?.exists).toBe(true);
  });

  it('claude.json에 없는 Codex 전용 후보는 그대로', async () => {
    const home = await makeCodexHome();
    const candidates = await listProjectCandidates({ home });
    expect(candidates.find((c) => c.path === '~/projects/gone')?.sources).toEqual(['codex-trust']);
  });
});

describe('프로젝트 스코프(projects/demo)', () => {
  it('<p>/AGENTS.md: instruction badge project + tool contains 엣지', async () => {
    const home = await makeCodexHome();
    const out = await codexAdapter.scan(makeCodexCtx(home), { kind: 'project', projectPath: join(home, 'projects', 'demo') });
    const instr = out.nodes.find((n): n is InstructionNode => n.kind === 'instruction');
    expect(instr?.id).toBe('instr:~/projects/demo/AGENTS.md');
    expect(instr?.role).toBe('agents-md');
    expect(instr?.occurrences[0]?.badge).toBe('project');
    expect(JSON.stringify(out)).not.toContain('프로젝트 규칙 한 줄');
    const edge = out.edges.find((e) => e.kind === 'contains' && e.to === instr?.id);
    expect(edge?.from).toBe(TOOL_ID);
    expect(edge?.confidence).toBe('confirmed');
  });

  it('AGENTS.md가 없는 프로젝트: 빈 출력', async () => {
    const home = await makeCodexHome();
    const out = await codexAdapter.scan(makeCodexCtx(home), { kind: 'project', projectPath: join(home, 'projects', 'none') });
    expect(out.nodes).toHaveLength(0);
    expect(out.edges).toHaveLength(0);
  });
});
