/**
 * Gemini CLI 어댑터(Tier 2, MCP·지침만).
 *
 * - detect: `~/.gemini/` 디렉터리가 있으면 installed.
 * - global: `~/.gemini/GEMINI.md`(role gemini-md, tool → instruction
 *   `contains`) + `~/.gemini/settings.json`(rootKey mcpServers, D5).
 * - 화이트리스트 읽기: 파일명을 지정해서만 연다.
 * - 절대 열지 않음: `oauth_creds.json`, `google_accounts.json`,
 *   `GEMINI.md.backup.*`, `COMMON-RULES.md`(설계 범위 밖).
 */
import { join } from 'node:path';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter, type Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { readInstruction } from '../../core/instructions';
import { emptyOutput } from '../../core/merge';
import { toDisplay } from '../../core/paths';
import { countSkills, scanMcpJsonFile, tier2ToolNode } from './common';

const ADAPTER_ID = 'gemini' as const;

/** GEMINI.md 존재 확인 → InstructionNode + contains 엣지. 개수(0/1)를 돌려준다. */
async function scanGeminiMd(ctx: ScanContext, emitter: Emitter, abs: string): Promise<number> {
  const stat = await ctx.fs.lstat(abs);
  if (!stat || (!stat.isFile && !stat.isSymlink)) return 0;
  const res = await readInstruction(ctx, abs, 'gemini-md', { tool: ADAPTER_ID, scope: 'global', badge: 'global' });
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: toDisplay(abs, ctx),
        code: toScanErrorCode(res.error.code),
        reason: '지침 파일을 읽지 못했습니다',
      });
    }
    return 0;
  }
  emitter.addNode(res.value);
  emitter.addEdge({
    kind: 'contains',
    from: 'tool:' + ADAPTER_ID,
    to: res.value.id,
    confidence: 'confirmed',
    evidence: [{ file: toDisplay(abs, ctx) }],
  });
  return 1;
}

export const geminiAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 2,
  displayName: 'Gemini',
  supportsProjectScope: false,

  /** `~/.gemini/` 디렉터리(또는 symlink)가 있으면 설치됨. */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = join(ctx.home, '.gemini');
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    if (scope.kind !== 'global') return emptyOutput();
    const emitter = createEmitter();
    const root = join(ctx.home, '.gemini');
    const instructions = await scanGeminiMd(ctx, emitter, join(root, 'GEMINI.md'));
    const mcp = await scanMcpJsonFile(ctx, emitter, {
      owner: ADAPTER_ID,
      file: join(root, 'settings.json'),
      rootKey: 'mcpServers',
      format: 'jsonc',
    });
    // skills 디렉터리가 있으면 개수만 센다(없으면 0).
    const skills = await countSkills(ctx, join(root, 'skills'));
    emitter.addNode(tier2ToolNode(ctx, { owner: ADAPTER_ID, displayName: 'Gemini', rootAbs: root, counts: { mcp, instructions, skills } }));
    return emitter.output();
  },
};
