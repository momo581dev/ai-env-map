/**
 * fixtures/native-skills 픽스처 헬퍼(기본 skill 탐색 경로 테스트용).
 *
 * fixtures/native-skills를 packages/scanner/.tmp/<랜덤>/home으로 복사하고,
 * 옵션은 사본 안에서만 적용한다. 커밋된 픽스처에는 절대경로가 없고, 실제 홈은
 * 절대 읽지 않는다. 만든 tmp 디렉터는 afterAll과 cleanupNativeSkillsHomes()로
 * 전부 지운다.
 */
import { afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, readdir, rename, rm, symlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// test/helpers/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureHome = join(repoRoot, 'fixtures', 'native-skills');
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

const tmpRoots: string[] = [];

afterAll(async () => {
  await cleanupNativeSkillsHomes();
});

/** 만든 tmp 디렉터를 전부 지운다(멱등). */
export async function cleanupNativeSkillsHomes(): Promise<void> {
  while (tmpRoots.length > 0) {
    const tmp = tmpRoots.pop()!;
    await rm(tmp, { recursive: true, force: true });
  }
}

/** omit 옵션. */
export type NativeSkillsOmit = 'agents' | 'claudeSkills' | 'claude' | 'opencode' | 'codex';

/** makeNativeSkillsHome 옵션. */
export interface NativeSkillsOptions {
  omit?: NativeSkillsOmit[];
  /** `.codex/skills/shared-alpha` → `../../.agents/skills/shared-alpha` symlink를 만든다. */
  codexSymlink?: boolean;
  /** `.agents/skills`를 `dotfiles/agent-skills`로 옮기고 symlink로 연결한다. */
  agentsViaSymlink?: boolean;
  /** `.agents/skills`를 지우고 끊어진 symlink로 대체한다. */
  brokenAgents?: boolean;
}

/** fixtures/native-skills 홈(tmp 사본) 경로를 돌려준다. */
export async function makeNativeSkillsHome(opts: NativeSkillsOptions = {}): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `native-skills-${randomUUID()}-`));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');

  const omit = new Set<NativeSkillsOmit>(opts.omit ?? []);
  const skipped = new Set<NativeSkillsOmit>([
    ...(omit.has('agents') ? (['agents'] as const) : []),
    ...(omit.has('claude') ? (['claude', 'claudeSkills'] as const) : []),
    ...(omit.has('opencode') ? (['opencode'] as const) : []),
    ...(omit.has('codex') ? (['codex'] as const) : []),
  ]);
  for (const entry of await readdir(fixtureHome)) {
    if (entry === '.agents' && skipped.has('agents')) continue;
    if (entry === '.claude' && skipped.has('claude')) continue;
    if (entry === '.config' && skipped.has('opencode')) continue;
    if (entry === '.codex' && skipped.has('codex')) continue;
    await cp(join(fixtureHome, entry), join(home, entry), { recursive: true });
  }
  if (omit.has('claudeSkills') && !omit.has('claude')) {
    await rm(join(home, '.claude', 'skills'), { recursive: true, force: true });
  }

  if (opts.agentsViaSymlink && !omit.has('agents')) {
    await mkdir(join(home, 'dotfiles'), { recursive: true });
    await rename(join(home, '.agents', 'skills'), join(home, 'dotfiles', 'agent-skills'));
    await symlink(join('..', 'dotfiles', 'agent-skills'), join(home, '.agents', 'skills'));
  }
  if (opts.brokenAgents && !omit.has('agents')) {
    await rm(join(home, '.agents', 'skills'), { recursive: true, force: true });
    await symlink(join('..', 'nowhere'), join(home, '.agents', 'skills'));
  }
  if (opts.codexSymlink && !omit.has('codex') && !omit.has('agents')) {
    await mkdir(join(home, '.codex', 'skills'), { recursive: true });
    await symlink(join('..', '..', '.agents', 'skills', 'shared-alpha'), join(home, '.codex', 'skills', 'shared-alpha'));
  }
  return home;
}
