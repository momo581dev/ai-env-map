/**
 * scanSkillsDir의 skills 디렉터리 부재·읽기 실패 처리(리뷰 M2).
 *
 * - ENOENT·ENOTDIR: 오류·경고 없이 빈 출력(플러그인 등 부재가 정상인 호출자).
 * - EACCES 등 다른 오류: ScanError 1개. 가짜 SafeFs로 오류를 주입한다
 *   (실제 권한 제거는 테스트 환경을 오염시키므로 쓰지 않는다).
 */
import { describe, expect, it } from 'vitest';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FsErrorCode, SafeFs } from '../../src/core/safe-fs';
import { createSafeFs } from '../../src/core/safe-fs';
import { scanSkillsDir } from '../../src/core/skills';
import { toolNodeId } from '../../src/core/ids';
import type { ScanContext } from '../../src/context';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureRoot = join(repoRoot, 'fixtures', 'core2');

const baseCtx: ScanContext = {
  home: fixtureRoot,
  homeReal: realpathSync(fixtureRoot),
  fs: createSafeFs(),
  now: () => new Date('2026-01-01T00:00:00Z'),
};

const owner = {
  owner: 'claude-code' as const,
  ownerNodeId: toolNodeId('claude-code'),
  scope: 'global' as const,
  badge: 'global' as const,
};

/** readDir만 지정 오류를 반환하는 가짜 SafeFs. 나머지 호출은 실제 SafeFs를 쓴다. */
function failingDirFs(code: FsErrorCode, reason: string): SafeFs {
  const real = createSafeFs();
  return {
    lstat: (p) => real.lstat(p),
    readText: (p, o) => real.readText(p, o),
    readDir: () => Promise.resolve({ ok: false, error: { reason, code } }),
    resolveLink: (p) => real.resolveLink(p),
    realpath: (p) => real.realpath(p),
    get accessLog(): readonly string[] {
      return real.accessLog;
    },
  };
}

describe('scanSkillsDir 디렉터리 부재 (리뷰 M2)', () => {
  it('존재하지 않는 경로: errors 0, warnings 0, 빈 출력', async () => {
    const out = await scanSkillsDir(baseCtx, join(fixtureRoot, 'no-such-dir'), owner);
    expect(out.nodes).toHaveLength(0);
    expect(out.edges).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
    expect(out.errors).toHaveLength(0);
  });
});

describe('scanSkillsDir 디렉터리 읽기 실패 (리뷰 M2)', () => {
  it('권한 거부(EACCES): ScanError 1개, 노드 없음', async () => {
    const ctx: ScanContext = { ...baseCtx, fs: failingDirFs('EACCES', '읽기 권한이 없음') };
    const out = await scanSkillsDir(ctx, join(fixtureRoot, 'locked'), owner);
    expect(out.nodes).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
    expect(out.errors).toHaveLength(1);
    expect(out.errors[0]?.adapter).toBe('claude-code');
    expect(out.errors[0]?.code).toBe('EACCES');
    expect(out.errors[0]?.path).toBe('~/locked');
    expect(out.errors[0]?.reason.length).toBeGreaterThan(0);
  });

  it('ENOTDIR(경로 중간에 파일)도 부재처럼 빈 출력', async () => {
    const ctx: ScanContext = { ...baseCtx, fs: failingDirFs('ENOTDIR', '경로 중간에 디렉터리가 아닌 항목이 있음') };
    const out = await scanSkillsDir(ctx, join(fixtureRoot, 'locked'), owner);
    expect(out.nodes).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
    expect(out.errors).toHaveLength(0);
  });
});
