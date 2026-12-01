/**
 * 공유 저장소 스캔(`~/.agents/skills`, `~/.ai/` 등).
 *
 * ToolId가 아닌 별도 스캐너이므로 Adapter가 아니라 (ctx, scope) →
 * AdapterOutput 함수다. SharedStoreNode를 만들어 링커가ToolNode와
 * 연결한다. 실제 구현은 7단계에서 한다.
 */
import type { AdapterOutput, ScanContext } from '../../context';
import type { ScanScope } from '../../adapter';
import { emptyOutput } from '../../core/merge';

export async function scanShared(_ctx: ScanContext, _scope: ScanScope): Promise<AdapterOutput> {
  // TODO(7단계)
  return emptyOutput();
}
