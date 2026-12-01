/**
 * Claude Desktop 어댑터(Tier 2, MCP만).
 *
 * - detect: `~/Library/Application Support/Claude/` 디렉터리가 있으면
 *   installed.
 * - global: `claude_desktop_config.json`의 `mcpServers`만 읽는다(없으면 0개).
 *   다른 키(`preferences` 등)는 무시한다.
 * - 화이트리스트 읽기: 파일명을 지정해서만 연다.
 */
import { join } from 'node:path';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter } from '../../core/emitter';
import { emptyOutput } from '../../core/merge';
import { scanMcpJsonFile, tier2ToolNode } from './common';

const ADAPTER_ID = 'claude-desktop' as const;

/** Claude Desktop 앱 데이터 디렉터리. */
function appDir(home: string): string {
  return join(home, 'Library', 'Application Support', 'Claude');
}

export const claudeDesktopAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 2,
  displayName: 'Claude Desktop',
  supportsProjectScope: false,

  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = appDir(ctx.home);
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    if (scope.kind !== 'global') return emptyOutput();
    const emitter = createEmitter();
    const root = appDir(ctx.home);
    const mcp = await scanMcpJsonFile(ctx, emitter, {
      owner: ADAPTER_ID,
      file: join(root, 'claude_desktop_config.json'),
      rootKey: 'mcpServers',
      format: 'jsonc',
    });
    emitter.addNode(tier2ToolNode(ctx, { owner: ADAPTER_ID, displayName: 'Claude Desktop', rootAbs: root, counts: { mcp, instructions: 0, skills: 0 } }));
    return emitter.output();
  },
};
