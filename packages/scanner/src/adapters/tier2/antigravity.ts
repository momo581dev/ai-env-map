/**
 * Antigravity 어댑터(Tier 2, MCP만).
 *
 * - detect: `~/.gemini/antigravity/` 디렉터리가 있으면 installed.
 * - global: `~/.gemini/antigravity/mcp_config.json`(rootKey mcpServers).
 * - 화이트리스트 읽기: 파일명을 지정해서만 연다.
 * - 절대 열지 않음: `mcp_oauth_tokens.json`(인증 토큰).
 */
import { join } from 'node:path';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter } from '../../core/emitter';
import { emptyOutput } from '../../core/merge';
import { scanMcpJsonFile, tier2ToolNode } from './common';

const ADAPTER_ID = 'antigravity' as const;

export const antigravityAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 2,
  displayName: 'Antigravity',
  supportsProjectScope: false,

  /** `~/.gemini/antigravity/` 디렉터리(또는 symlink)가 있으면 설치됨. */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = join(ctx.home, '.gemini', 'antigravity');
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    if (scope.kind !== 'global') return emptyOutput();
    const emitter = createEmitter();
    const root = join(ctx.home, '.gemini', 'antigravity');
    const mcp = await scanMcpJsonFile(ctx, emitter, {
      owner: ADAPTER_ID,
      file: join(root, 'mcp_config.json'),
      rootKey: 'mcpServers',
      format: 'jsonc',
    });
    emitter.addNode(tier2ToolNode(ctx, { owner: ADAPTER_ID, displayName: 'Antigravity', rootAbs: root, counts: { mcp, instructions: 0, skills: 0 } }));
    return emitter.output();
  },
};
