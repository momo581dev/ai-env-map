/**
 * Claude Code 어댑터(Tier 1).
 *
 * detect·실제 파싱은 3단계(코어)·4단계(플러그인)에서 구현한다.
 * 지금은 자리표시 스텁이다.
 */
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

  async detect(_ctx: ScanContext): Promise<DetectResult> {
    // TODO(3단계)
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    const core = await scanCore(ctx, scope);
    const plugins = await scanPlugins(ctx, scope);
    return mergeOutputs(core, plugins);
  },
};
