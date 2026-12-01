/**
 * Claude Code 어댑터(Tier 1).
 *
 * detect·코어 스캔은 3단계, 플러그인 스캔은 4단계에서 구현한다.
 */
import { join } from 'node:path';
import { mergeOutputs } from '../../core/merge';
import { scanCore } from './core';
import { scanPlugins } from './plugins';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';

export const claudeCodeAdapter: Adapter = {
  id: 'claude-code',
  tier: 1,
  displayName: 'Claude Code',
  supportsProjectScope: true,

  /**
   * `<home>/.claude/` 디렉터리 또는 `<home>/.claude.json` 파일 중 하나라도
   * 있으면 설치된 것으로 본다. roots는 존재하는 것들의 절대경로다.
   */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const roots: string[] = [];
    const dotClaudeStat = await ctx.fs.lstat(join(ctx.home, '.claude'));
    if (dotClaudeStat && (dotClaudeStat.isDirectory || dotClaudeStat.isSymlink)) {
      roots.push(join(ctx.home, '.claude'));
    }
    const claudeJsonStat = await ctx.fs.lstat(join(ctx.home, '.claude.json'));
    if (claudeJsonStat && (claudeJsonStat.isFile || claudeJsonStat.isSymlink)) {
      roots.push(join(ctx.home, '.claude.json'));
    }
    if (roots.length === 0) return { installed: false };
    return { installed: true, roots };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    const core = await scanCore(ctx, scope);
    const plugins = await scanPlugins(ctx, scope);
    return mergeOutputs(core, plugins);
  },
};
