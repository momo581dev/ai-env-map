/**
 * 리뷰 보안 묶음 M1 검증: readText는 정규 파일만 읽는다.
 * FIFO·디렉터리는 열지 않고 즉시 실패하며, 거부 대상으로 향한 symlink는
 * DENIED다. accessLog에는 실제로 읽은 파일만 기록된다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSafeFs } from '../../src/core/safe-fs';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

let tmpRoot = '';

beforeAll(async () => {
  // .tmp/는 gitignore 대상(gitignore: packages/*/.tmp/).
  await mkdir(tmpBase, { recursive: true });
  tmpRoot = await mkdtemp(join(tmpBase, `safe-fs-review-${randomUUID()}-`));
  await writeFile(join(tmpRoot, 'auth.json'), '{"SECRET_SENTINEL_SAFER":1}', 'utf8');
  await writeFile(join(tmpRoot, 'plain.txt'), 'ok', 'utf8');
});

afterAll(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

describe('readText 비정규 파일 차단(리뷰 M1)', () => {
  it('FIFO는 열지 않고 1초 안에 실패를 돌려준다', async () => {
    const fifoPath = join(tmpRoot, 'pipe.fifo');
    try {
      // macOS·Linux 전제. mkfifo가 없는 환경에서는 테스트를 건너뛴다.
      execFileSync('mkfifo', [fifoPath]);
    } catch {
      console.warn('mkfifo를 쓸 수 없어 FIFO 테스트를 건너뛴다');
      return;
    }
    const fs = createSafeFs();
    const started = Date.now();
    const res = await fs.readText(fifoPath);
    expect(Date.now() - started).toBeLessThan(1000);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('UNKNOWN');
    expect(res.error.reason).toBe('일반 파일이 아닙니다');
    expect(fs.accessLog).not.toContain(fifoPath);
  });

  it('디렉터리 경로도 실패를 돌려준다', async () => {
    const fs = createSafeFs();
    const res = await fs.readText(tmpRoot);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('UNKNOWN');
    expect(res.error.reason).toBe('일반 파일이 아닙니다');
    expect(fs.accessLog).not.toContain(tmpRoot);
  });

  it('정규 파일은 여전히 읽힌다', async () => {
    const fs = createSafeFs();
    const res = await fs.readText(join(tmpRoot, 'plain.txt'));
    expect(res.ok).toBe(true);
    expect(fs.accessLog).toContain(join(tmpRoot, 'plain.txt'));
  });
});

describe('readText symlink 차단(리뷰 M1 보강 테스트)', () => {
  it('auth.json으로 향한 symlink는 DENIED이고 accessLog에 기록되지 않는다', async () => {
    await symlink('auth.json', join(tmpRoot, 'link.md'));
    const fs = createSafeFs();
    const p = join(tmpRoot, 'link.md');
    const res = await fs.readText(p);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('DENIED');
    expect(fs.accessLog).not.toContain(p);
    expect(JSON.stringify(res)).not.toContain('SECRET_SENTINEL');
  });
});
