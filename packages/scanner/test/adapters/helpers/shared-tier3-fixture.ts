/**
 * 공유 저장소 · Tier 3 픽스처 헬퍼(7b단계).
 *
 * fixtures/shared 또는 fixtures/tier3를 packages/scanner/.tmp/<랜덤>/home으로
 * 복사한다. 커밋된 픽스처에는 절대경로가 없으므로 clone 환경마다 안전하고,
 * 실제 홈은 절대 읽지 않는다. 만든 tmp 디렉터리는 afterAll에 전부 지운다.
 */
import { afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// test/adapters/helpers/에서 저장소 루트까지 5단계 위다.
const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

/** fixtures/<name>을 tmp 홈으로 복사해 홈 경로를 돌려준다. */
async function makeHome(fixture: string): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `shared-tier3-${randomUUID()}-`));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');
  await cp(join(repoRoot, 'fixtures', fixture), home, { recursive: true });
  return home;
}

/** fixtures/shared 홈(~/.agents/skills + lockfile + ~/.ai/AGENTS.md). */
export function makeSharedHome(): Promise<string> {
  return makeHome('shared');
}

/** fixtures/tier3 홈(dot 디렉터 자동 탐색 대상). */
export function makeTier3Home(): Promise<string> {
  return makeHome('tier3');
}

/**
 * fixtures/tier3-linked 홈 + 런타임 symlink(공유 저장소 링크 전용 Tier 3 도구).
 *
 * - symlink는 테스트 런타임에 만든다: `../../.agents/skills/<이름>`을 가리키는
 *   형태로, skill 설치 도구가 일괄 생성한 실제 모습을 흉내 낸다.
 * - .linka·.linkb: 루트가 skills/뿐이고 항목이 전부 공유 저장소 symlink('all').
 *   .linka에는 무시 대상인 .DS_Store(루트·skills/)도 둔다.
 * - .mixed: 루트에 config.json이 추가로 있고(symlink 1 + 실제 디렉터리 skill
 *   gamma + 끊어진 symlink ghost) → 'some'.
 * - .bare: 빈 skills/ → 'none'.
 */
export async function makeTier3LinkedHome(): Promise<string> {
  const home = await makeHome('tier3-linked');
  await mkdir(join(home, '.linka', 'skills'), { recursive: true });
  await mkdir(join(home, '.linkb', 'skills'), { recursive: true });
  await mkdir(join(home, '.bare', 'skills'), { recursive: true });
  await writeFile(join(home, '.linka', '.DS_Store'), '');
  await writeFile(join(home, '.linka', 'skills', '.DS_Store'), '');
  const link = (dir: string, name: string) =>
    symlink(join('..', '..', '.agents', 'skills', name), join(home, dir, 'skills', name));
  await link('.linka', 'alpha');
  await link('.linka', 'beta');
  await link('.linkb', 'alpha');
  await link('.mixed', 'alpha');
  await link('.mixed', 'ghost');
  return home;
}
