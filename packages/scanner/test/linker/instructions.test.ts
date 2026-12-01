/**
 * 링커 교차 판정 ③: 지침 복사본 비교(D2) 테스트.
 *
 * packages/scanner/.tmp/에 가짜 홈을 만들어 match·contains·mismatch, 읽기 실패 시
 * 판정 생략, 그리고 결과에 본문 문구가 남지 않음을 검증한다.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSafeFs, link, readInstruction } from '@ai-env/scanner';
import type { SafeFs, ScanContext, ScopedOutput } from '@ai-env/scanner';
import type { InstructionNode, ToolId } from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';

const TMP_ROOT = fileURLToPath(new URL('../../.tmp/', import.meta.url));
const ORIGINAL = ['# 공유 지침', '', 'ZUNIQUE_SENTENCE_XYZ 이 문장은 원본 본문이다.', '', '- 규칙 하나'].join('\n');

let home = '';
let fs: SafeFs;
let ctx: ScanContext;

beforeAll(async () => {
  await mkdir(TMP_ROOT, { recursive: true });
  home = await mkdtemp(join(TMP_ROOT, 'instr-home-'));
  fs = createSafeFs();
  ctx = { home, homeReal: home, fs, now: () => new Date(0) };
});

afterAll(async () => {
  if (home !== '') await rm(home, { recursive: true, force: true });
});

async function writeAt(homeDir: string, rel: string, text: string): Promise<void> {
  const abs = join(homeDir, rel);
  await mkdir(dirname(abs), { recursive: true });
  await writeFile(abs, text, 'utf8');
}

async function instrAt(homeDir: string, rel: string, role: InstructionNode['role'], tool: ToolId): Promise<InstructionNode> {
  const localCtx: ScanContext = { home: homeDir, homeReal: homeDir, fs, now: ctx.now };
  const res = await readInstruction(localCtx, join(homeDir, rel), role, { tool, scope: 'global', badge: 'global' });
  if (!res.ok) throw new Error(res.error.code);
  return res.value;
}

function out(nodes: InstructionNode[]): ScopedOutput {
  return { scope: 'global', output: { nodes, edges: [], warnings: [], errors: [] } };
}

const ORIGIN_ID = 'instr:~/.ai/AGENTS.md';
const CODEX_ID = 'instr:~/.codex/AGENTS.md';
const GEMINI_ID = 'instr:~/.gemini/GEMINI.md';

describe('링커 지침 복사본 비교', () => {
  it('CRLF·끝 공백만 다른 복사본은 match, 원본에 문단을 더한 복사본은 contains가 된다', async () => {
    await writeAt(home, '.ai/AGENTS.md', ORIGINAL);
    await writeAt(home, '.codex/AGENTS.md', ORIGINAL.split('\n').map((l) => `${l}  `).join('\r\n'));
    await writeAt(home, '.gemini/GEMINI.md', `${ORIGINAL}\n\n추가된 GEMINI_ONLY 문단이다.`);

    const linked = await link(
      [out([await instrAt(home, '.ai/AGENTS.md', 'agents-md', 'shared'), await instrAt(home, '.codex/AGENTS.md', 'agents-md', 'codex'), await instrAt(home, '.gemini/GEMINI.md', 'gemini-md', 'gemini')])],
      ctx,
    );

    const codex = linked.edges.find((e) => e.id === edgeId('copiedFrom', CODEX_ID, ORIGIN_ID));
    expect(codex?.confidence).toBe('inferred');
    expect(codex?.detail).toEqual({ copyStatus: 'match' });
    expect(codex?.evidence.map((e) => e.file)).toEqual(['~/.codex/AGENTS.md', '~/.ai/AGENTS.md']);
    expect(linked.edges.find((e) => e.id === edgeId('copiedFrom', GEMINI_ID, ORIGIN_ID))?.detail).toEqual({ copyStatus: 'contains' });
    expect(linked.warnings).toHaveLength(0);

    // 본문 문구가 결과 어디에도 남지 않는다.
    const dumped = JSON.stringify(linked);
    expect(dumped).not.toContain('ZUNIQUE_SENTENCE_XYZ');
    expect(dumped).not.toContain('GEMINI_ONLY');
  });

  it('완전히 다른 복사본은 copiedFrom(mismatch) 엣지와 instruction-copy-mismatch 경고를 남긴다', async () => {
    const home2 = await mkdtemp(join(TMP_ROOT, 'instr-mismatch-'));
    try {
      await writeAt(home2, '.ai/AGENTS.md', ORIGINAL);
      await writeAt(home2, '.codex/AGENTS.md', '# 전혀 다른 로컬 지침\n\n내용이 다르다.');
      const ctx2: ScanContext = { home: home2, homeReal: home2, fs, now: () => new Date(0) };
      const linked = await link([out([await instrAt(home2, '.ai/AGENTS.md', 'agents-md', 'shared'), await instrAt(home2, '.codex/AGENTS.md', 'agents-md', 'codex')])], ctx2);

      const copied = linked.edges.find((e) => e.id === edgeId('copiedFrom', CODEX_ID, ORIGIN_ID));
      expect(copied?.detail).toEqual({ copyStatus: 'mismatch' });
      expect(linked.warnings).toHaveLength(1);
      expect(linked.warnings[0]?.kind).toBe('instruction-copy-mismatch');
      expect(linked.warnings[0]?.message).toBe('~/.codex/AGENTS.md가 공유 지침과 내용이 다릅니다');
      expect(linked.warnings[0]?.nodeIds).toEqual([CODEX_ID, ORIGIN_ID]);
    } finally {
      await rm(home2, { recursive: true, force: true });
    }
  });

  it('본문 재읽기가 실패하면(match가 아닌 경우) 판정을 생략한다', async () => {
    await writeAt(home, '.ai/AGENTS.md', ORIGINAL);
    await writeAt(home, '.codex/AGENTS.md', `${ORIGINAL}\n\n덧붙인 문단이다.`);
    const nodes = [await instrAt(home, '.ai/AGENTS.md', 'agents-md', 'shared'), await instrAt(home, '.codex/AGENTS.md', 'agents-md', 'codex')];
    await rm(join(home, '.codex/AGENTS.md')); // 노드 생성 뒤 파일 삭제 → 재읽기 실패

    const linked = await link([out(nodes)], ctx);

    expect(linked.edges.find((e) => e.kind === 'copiedFrom')).toBeUndefined();
    expect(linked.warnings).toHaveLength(0);
  });

  it('본문 재읽기가 일어나면 SafeFs accessLog에 codex·gemini 실제 경로가 기록된다', async () => {
    await writeAt(home, '.ai/AGENTS.md', ORIGINAL);
    await writeAt(home, '.codex/AGENTS.md', `${ORIGINAL}\n\nCODEX_ONLY 문단이다.`);
    await writeAt(home, '.gemini/GEMINI.md', `${ORIGINAL}\n\nGEMINI_ONLY 문단이다.`);

    const nodes = [
      await instrAt(home, '.ai/AGENTS.md', 'agents-md', 'shared'),
      await instrAt(home, '.codex/AGENTS.md', 'agents-md', 'codex'),
      await instrAt(home, '.gemini/GEMINI.md', 'gemini-md', 'gemini'),
    ];
    // 노드 생성 시의 읽기와 구분하기 위해 link() 직전 로그를 스냅샷한다.
    const loggedBefore = fs.accessLog.length;
    const linked = await link([out(nodes)], ctx);

    // 두 복사본 모두 해시가 달라 본문 재읽기(contains)가 일어난다.
    expect(linked.edges.find((e) => e.id === edgeId('copiedFrom', CODEX_ID, ORIGIN_ID))?.detail).toEqual({ copyStatus: 'contains' });
    expect(linked.edges.find((e) => e.id === edgeId('copiedFrom', GEMINI_ID, ORIGIN_ID))?.detail).toEqual({ copyStatus: 'contains' });
    const newlyLogged = fs.accessLog.slice(loggedBefore);
    expect(newlyLogged).toContain(join(home, '.codex/AGENTS.md'));
    expect(newlyLogged).toContain(join(home, '.gemini/GEMINI.md'));
  });
});
