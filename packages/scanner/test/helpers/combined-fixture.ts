/**
 * 결합 픽스처(fixtures/combined) 헬퍼(8b단계).
 *
 * fixtures/combined을 packages/scanner/.tmp/<랜덤>/home으로 복사하고,
 * installed_plugins.json의 __HOME__ 토큰을 실제 tmp 경로로 치환하며,
 * 깨진 symlink(.claude/skills/broken → ../nowhere)를 실행 시 만든다.
 * 커밋된 픽스처에는 절대경로가 없고, 실제 홈은 절대 읽지 않는다.
 */
import { afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScanContext } from '../../src/context';
import { createSafeFs } from '../../src/core/safe-fs';

// test/helpers/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureHome = join(repoRoot, 'fixtures', 'combined');
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

/** fixtures/combined을 tmp 홈으로 복사하고 토큰 치환·깨진 symlink를 만든다. */
export async function makeCombinedHome(): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `combined-${randomUUID()}-`));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');
  await cp(fixtureHome, home, { recursive: true });
  const installed = join(home, '.claude', 'plugins', 'installed_plugins.json');
  const text = await readFile(installed, 'utf8');
  await writeFile(installed, text.replaceAll('__HOME__', home), 'utf8');
  await symlink('../nowhere', join(home, '.claude', 'skills', 'broken'));
  return home;
}

/** 홈 기준 ScanContext. 시각은 고정해 결정적 출력을 만든다. */
export function makeCombinedCtx(home: string): ScanContext {
  return {
    home,
    homeReal: realpathSync(home),
    fs: createSafeFs(),
    now: () => new Date('2026-01-01T00:00:00Z'),
  };
}
