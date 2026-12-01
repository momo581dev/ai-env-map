/**
 * 리뷰 보안 묶음 H2 검증: 지침 import는 로컬 .md 경로만 따라간다.
 * URL(비밀 포함)·패키지(@scope/pkg)·비-`.md` 토큰은 저장도 접근도 하지 않는다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSafeFs } from '../../src/core/safe-fs';
import { extractClaudeImports, readInstruction } from '../../src/core/instructions';
import type { ScanContext } from '../../src/context';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

/** import 토큰 시나리오. URL 토큰에 비밀값 센티널을 묻는다. */
const SAMPLE =
  'see @~/.npmrc and @https://user:SECRET_SENTINEL_IMP@example.com/a and @types/node and @./real.md';

let tmpRoot = '';
let ctx: ScanContext;

beforeAll(async () => {
  // .tmp/는 gitignore 대상(gitignore: packages/*/.tmp/).
  await mkdir(tmpBase, { recursive: true });
  tmpRoot = await mkdtemp(join(tmpBase, `instr-review-${randomUUID()}-`));
  await writeFile(join(tmpRoot, 'CLAUDE.md'), `${SAMPLE}\n`, 'utf8');
  await writeFile(join(tmpRoot, 'real.md'), '# real.md 본문\n', 'utf8');
  ctx = {
    home: tmpRoot,
    homeReal: tmpRoot,
    fs: createSafeFs(),
    now: () => new Date('2026-01-01T00:00:00Z'),
  };
});

afterAll(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

describe('extractClaudeImports(리뷰 H2)', () => {
  it('로컬 .md 경로만 남기고 URL·패키지·비-`.md` 토큰은 버린다', () => {
    expect(extractClaudeImports(SAMPLE)).toEqual(['./real.md']);
  });

  it('확장자가 다른 로컬 경로도 버린다', () => {
    expect(extractClaudeImports('ref @./doc.txt and @~/notes.txt end')).toEqual([]);
  });

  it('`.md` 확장자는 대소문자를 무시한다', () => {
    expect(extractClaudeImports('ref @./Doc.MD end')).toEqual(['./Doc.MD']);
  });
});

describe('readInstruction(리뷰 H2)', () => {
  it('imports는 ./real.md 하나뿐이다', async () => {
    const res = await readInstruction(ctx, join(tmpRoot, 'CLAUDE.md'), 'claude-md', {
      tool: 'claude-code',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.imports).toEqual([{ raw: './real.md', resolved: '~/real.md' }]);
  });

  it('결과 JSON에 .npmrc·URL 비밀값·패키지 토큰이 남지 않는다', async () => {
    const res = await readInstruction(ctx, join(tmpRoot, 'CLAUDE.md'), 'claude-md', {
      tool: 'claude-code',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const json = JSON.stringify(res.value);
    expect(json).not.toContain('.npmrc');
    expect(json).not.toContain('SECRET_SENTINEL_IMP');
    expect(json).not.toContain('types/node');
  });

  it('버려진 토큰의 경로는 접근(accessLog) 기록에도 없다', async () => {
    const res = await readInstruction(ctx, join(tmpRoot, 'CLAUDE.md'), 'claude-md', {
      tool: 'claude-code',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(true);
    expect(ctx.fs.accessLog).not.toContain(join(tmpRoot, '.npmrc'));
  });
});
