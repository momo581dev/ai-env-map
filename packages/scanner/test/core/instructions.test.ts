import { beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createSafeFs } from '../../src/core/safe-fs';
import {
  containsNormalized,
  extractClaudeImports,
  normalizeForCompare,
  readInstruction,
} from '../../src/core/instructions';
import type { ScanContext } from '../../src/context';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureRoot = join(repoRoot, 'fixtures', 'core2');

const ctx: ScanContext = {
  home: fixtureRoot,
  homeReal: realpathSync(fixtureRoot),
  fs: createSafeFs(),
  now: () => new Date('2026-01-01T00:00:00Z'),
};

async function readText(abs: string): Promise<string> {
  const res = await ctx.fs.readText(abs);
  if (!res.ok) throw new Error(`픽스처를 못 읽음: ${abs}`);
  return res.value;
}

describe('normalizeForCompare', () => {
  it('CRLF·줄 끝 공백·연속 빈 줄 차이를 없앤다', () => {
    expect(normalizeForCompare('a  \r\nb\t\r\n\r\n\r\nc\r\n')).toBe(normalizeForCompare('a\nb\n\nc\n'));
    expect(normalizeForCompare('  앞뒤 공백  ')).toBe('앞뒤 공백');
  });

  it('AGENTS.md와 COPY.md(차이: CRLF·끝 공백·빈 줄)는 정규화 해시가 같다', async () => {
    const a = normalizeForCompare(await readText(join(fixtureRoot, 'instr', 'AGENTS.md')));
    const b = normalizeForCompare(await readText(join(fixtureRoot, 'instr', 'COPY.md')));
    expect(a).toBe(b);
  });
});

describe('containsNormalized', () => {
  it('복사본이 원본을 포함하면 참이다', async () => {
    const original = await readText(join(fixtureRoot, 'instr', 'AGENTS.md'));
    expect(containsNormalized(`추가 머리글\n${original}\n추가 꼬리글`, original)).toBe(true);
  });

  it('원본이 비어 있으면 거짓이다', () => {
    expect(containsNormalized('x', '')).toBe(false);
    expect(containsNormalized('x', '  \n \n')).toBe(false);
  });

  it('원본을 포함하지 않으면 거짓이다', () => {
    expect(containsNormalized('전혀 다른 텍스트', '# 공용 지침\n\n본문이 다르다.')).toBe(false);
  });
});

describe('extractClaudeImports', () => {
  it('CLAUDE.md 픽스처에서는 정확히 [./AGENTS.md, ./missing.md]만 나온다', async () => {
    const text = await readText(join(fixtureRoot, 'instr', 'CLAUDE.md'));
    expect(extractClaudeImports(text)).toEqual(['./AGENTS.md', './missing.md']);
  });

  it('줄 시작과 공백 뒤 @ 토큰만 추출한다', () => {
    expect(extractClaudeImports('@/abs/a.md\n참조 @~/docs/x.md 끝')).toEqual(['/abs/a.md', '~/docs/x.md']);
    expect(extractClaudeImports('상대 참조 @상대/경로.md 끝')).toEqual(['상대/경로.md']);
  });

  it('이메일처럼 @ 앞이 단어 문자인 경우는 제외한다', () => {
    expect(extractClaudeImports('문의는 [MASKED_EMAIL] 로')).toEqual([]);
  });

  it('펜스 코드 블록과 인라인 코드는 제외한다', () => {
    expect(extractClaudeImports('```\n@./in-fence.md\n```\n@./real.md')).toEqual(['./real.md']);
    expect(extractClaudeImports('~~~\n@./in-tildes.md\n~~~\n@./real.md')).toEqual(['./real.md']);
    expect(extractClaudeImports('인라인 `@./in-code.md` 끝')).toEqual([]);
  });

  it('같은 토큰은 한 번만 돌려준다(순서 유지)', () => {
    expect(extractClaudeImports('@./a.md 다시 @./a.md 그리고 @./b.md')).toEqual(['./a.md', './b.md']);
  });
});

describe('readInstruction', () => {
  it('AGENTS.md를 읽고 헤시·바이트수·경로를 채운다', async () => {
    const res = await readInstruction(ctx, join(fixtureRoot, 'instr', 'AGENTS.md'), 'agents-md', {
      tool: 'codex',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const node = res.value;
    expect(node.id).toBe('instr:~/instr/AGENTS.md');
    expect(node.name).toBe('AGENTS.md');
    expect(node.realPath).toBe('~/instr/AGENTS.md');
    expect(node.bytes).toBeGreaterThan(0);
    expect(node.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(node.normalizedSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(node.occurrences[0]?.path.path).toBe('~/instr/AGENTS.md');
  });

  it('AGENTS.md와 COPY.md는 정규화 해시가 같다(design.md 5절 "일치")', async () => {
    const a = await readInstruction(ctx, join(fixtureRoot, 'instr', 'AGENTS.md'), 'agents-md', {
      tool: 'codex',
      scope: 'global',
      badge: 'global',
    });
    const b = await readInstruction(ctx, join(fixtureRoot, 'instr', 'COPY.md'), 'agents-md', {
      tool: 'codex',
      scope: 'global',
      badge: 'global',
    });
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(b.value.normalizedSha256).toBe(a.value.normalizedSha256);
  });

  it('CLAUDE.md import는 해석되고, 없는 대상은 missing:true다', async () => {
    const res = await readInstruction(ctx, join(fixtureRoot, 'instr', 'CLAUDE.md'), 'claude-md', {
      tool: 'claude-code',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.id).toBe('instr:~/instr/CLAUDE.md');
    expect(res.value.imports).toEqual([
      { raw: './AGENTS.md', resolved: '~/instr/AGENTS.md' },
      { raw: './missing.md', resolved: '~/instr/missing.md', missing: true },
    ]);
  });

  it('본문 텍스트는 결과 어디에도 남지 않는다', async () => {
    const res = await readInstruction(ctx, join(fixtureRoot, 'instr', 'CLAUDE.md'), 'claude-md', {
      tool: 'claude-code',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const json = JSON.stringify(res);
    expect(json).not.toContain('CLAUDE_BODY_MARKER_ABC');
    expect(json).not.toContain('본문 유출 검사 문구');
    expect(json).not.toContain('ignored.md');
    expect(json).not.toContain('[MASKED_EMAIL]');
  });

  it('없는 파일은 ok:false를 돌려준다', async () => {
    const res = await readInstruction(ctx, join(fixtureRoot, 'instr', 'none.md'), 'agents-md', {
      tool: 'codex',
      scope: 'global',
      badge: 'global',
    });
    expect(res.ok).toBe(false);
  });
});
