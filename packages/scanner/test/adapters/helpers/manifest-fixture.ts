/**
 * Claude Code 매니페스트 필드별 규칙 픽스처 헬퍼(3b 단계).
 *
 * fixtures/claude-code-plugins-manifest를 packages/scanner/.tmp/<랜덤>/home으로
 * 복사하고 installed_plugins.json의 __HOME__ 토큰을 실제 tmp 경로로 치환한다.
 * 실제 홈은 절대 읽지 않는다. 만든 tmp 디렉터리는 afterAll에 지운다.
 */
import { afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScanContext } from '../../../src/context';
import { createSafeFs } from '../../../src/core/safe-fs';

// test/adapters/helpers/에서 저장소 루트까지 5단계 위다.
const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url));
const fixtureHome = join(repoRoot, 'fixtures', 'claude-code-plugins-manifest');
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

async function newTmp(): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `claude-manifest-${randomUUID()}-`));
  tmpRoots.push(tmp);
  return tmp;
}

/** 픽스처를 tmp 홈으로 복사하고 __HOME__ 토큰을 치환한다. 홈 경로를 돌려준다. */
export async function makeManifestHome(): Promise<string> {
  const tmp = await newTmp();
  const home = join(tmp, 'home');
  await cp(fixtureHome, home, { recursive: true });
  const installed = join(home, '.claude', 'plugins', 'installed_plugins.json');
  const text = await readFile(installed, 'utf8');
  await writeFile(installed, text.replaceAll('__HOME__', home), 'utf8');
  return home;
}

/** 홈 기준 ScanContext. 시각은 고정해 결정적 출력을 만든다. */
export function makeManifestCtx(home: string): ScanContext {
  return {
    home,
    homeReal: realpathSync(home),
    fs: createSafeFs(),
    now: () => new Date('2026-01-01T00:00:00Z'),
  };
}
