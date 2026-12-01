/**
 * Claude Code 코어 스캔(settings.json, agents, skills, MCP 등).
 * 실제 파싱은 3단계에서 구현한다.
 */
import type { AdapterOutput, ScanContext } from '../../context';
import type { ScanScope } from '../../adapter';
import { emptyOutput } from '../../core/merge';

export async function scanCore(_ctx: ScanContext, _scope: ScanScope): Promise<AdapterOutput> {
  // TODO(3단계)
  return emptyOutput();
}
