/**
 * Claude Code 플러그인 스캔(installed_plugins.json, enabledPlugins 등).
 * 실제 파싱은 4단계에서 구현한다.
 */
import type { ScanContext } from '../../context';
import type { ScanScope } from '../../adapter';
import { emptyOutput } from '../../core/merge';
import type { AdapterOutput } from '../../context';

export async function scanPlugins(_ctx: ScanContext, _scope: ScanScope): Promise<AdapterOutput> {
  // TODO(4단계)
  return emptyOutput();
}
