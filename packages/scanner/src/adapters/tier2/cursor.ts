/**
 * Cursor 어댑터(Tier 2, MCP·지침만).
 *
 * - detect: `~/.cursor/` 디렉터리가 있으면 installed.
 * - global: `~/.cursor/mcp.json`(rootKey mcpServers) + `~/.cursor/skills/`
 *   개수(있으면 counts.skills). 지침 파일은 v1 범위 밖이다.
 * - 파일명을 지정해서만 연다(화이트리스트 읽기).
 */
import { join } from 'node:path';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import { createEmitter } from '../../core/emitter';
import type { AdapterOutput, ScanContext } from '../../context';
import { emptyOutput } from '../../core/merge';
import { countSkills, scanMcpJsonFile, tier2ToolNode } from './common';

const ADAPTER_ID = 'cursor' as const;

export const cursorAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 2,
  displayName: 'Cursor',
  supportsProjectScope: false,

  /** `~/.cursor/` 디렉터리(또는 symlink)가 있으면 설치됨. */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = join(ctx.home, '.cursor');
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    if (scope.kind !== 'global') return emptyOutput();
    const emitter = createEmitter();
    const root = join(ctx.home, '.cursor');
    const mcp = await scanMcpJsonFile(ctx, emitter, {
      owner: ADAPTER_ID,
      file: join(root, 'mcp.json'),
      rootKey: 'mcpServers',
      format: 'jsonc',
    });
    const skills = await countSkills(ctx, join(root, 'skills'));
    emitter.addNode(tier2ToolNode(ctx, { owner: ADAPTER_ID, displayName: 'Cursor', rootAbs: root, counts: { mcp, instructions: 0, skills } }));
    return emitter.output();
  },
};
