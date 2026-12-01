/**
 * Tier 2 · Orca 픽스처 헬퍼(7단계).
 *
 * fixtures/tier2 또는 fixtures/orca를 packages/scanner/.tmp/<랜덤>/home으로
 * 복사한다. 커밋된 픽스처에는 절대경로가 없으므로 clone 환경마다 안전하고,
 * 실제 홈은 절대 읽지 않는다. 만든 tmp 디렉터리는 afterAll에 전부 지운다.
 */
import { afterAll } from 'vitest';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ScanContext } from '../../../src/context';
import { createSafeFs } from '../../../src/core/safe-fs';

// test/adapters/helpers/에서 저장소 루트까지 5단계 위다.
const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

async function newTmp(): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `tier2-orca-${randomUUID()}-`));
  tmpRoots.push(tmp);
  return tmp;
}

/** fixtures/<name>을 tmp 홈으로 복사해 홈 경로를 돌려준다. */
async function makeHome(fixture: string): Promise<string> {
  const tmp = await newTmp();
  const home = join(tmp, 'home');
  await cp(join(repoRoot, 'fixtures', fixture), home, { recursive: true });
  return home;
}

/** fixtures/tier2 홈(Cursor·Gemini·Antigravity·VS Code·Claude Desktop). */
export function makeTier2Home(): Promise<string> {
  return makeHome('tier2');
}

/** fixtures/orca 홈(Orca 흔적 + 공유 skill 다이제스트). */
export function makeOrcaHome(): Promise<string> {
  return makeHome('orca');
}

/** 홈 기준 ScanContext. 시각은 고정해 결정적 출력을 만든다. */
export function makeTier2Ctx(home: string): ScanContext {
  return {
    home,
    homeReal: realpathSync(home),
    fs: createSafeFs(),
    now: () => new Date('2026-01-01T00:00:00Z'),
  };
}

/** Orca 테스트가 같은 ctx 팩토리를 쓴다(별도 alias). */
export const makeOrcaCtx = makeTier2Ctx;
