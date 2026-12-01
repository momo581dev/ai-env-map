/**
 * VS Code 어댑터(Tier 2, MCP만).
 *
 * - detect: `~/Library/Application Support/Code/User/` 디렉터리가 있으면
 *   installed.
 * - global: `mcp.json`(rootKey **servers**, VS Code는 `servers` 키를 쓴다).
 *   빈 파일은 "설정 없음"(오류 아님). `inputs` 키는 무시한다.
 * - 화이트리스트 읽기: 파일명을 지정해서만 연다.
 */
import { join } from 'node:path';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter } from '../../core/emitter';
import { emptyOutput } from '../../core/merge';
import { scanMcpJsonFile, tier2ToolNode } from './common';

const ADAPTER_ID = 'vscode' as const;

/** VS Code 사용자 설정 디렉터리. */
function userDir(home: string): string {
  return join(home, 'Library', 'Application Support', 'Code', 'User');
}

export const vscodeAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 2,
  displayName: 'VS Code',
  supportsProjectScope: false,

  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = userDir(ctx.home);
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    if (scope.kind !== 'global') return emptyOutput();
    const emitter = createEmitter();
    const root = userDir(ctx.home);
    const mcp = await scanMcpJsonFile(ctx, emitter, {
      owner: ADAPTER_ID,
      file: join(root, 'mcp.json'),
      rootKey: 'servers',
      format: 'jsonc',
    });
    emitter.addNode(tier2ToolNode(ctx, { owner: ADAPTER_ID, displayName: 'VS Code', rootAbs: root, counts: { mcp, instructions: 0, skills: 0 } }));
    return emitter.output();
  },
};
