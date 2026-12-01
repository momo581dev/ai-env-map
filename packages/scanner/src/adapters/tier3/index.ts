/**
 * Tier 3 동적 어댑터(홈 1단계 dot 디렉터리 중 skills/가 있는 도구 자동 탐색).
 *
 * 탐색 결과에 따라 여러 Adapter가 만들어지므로 고정 Adapter가 아니라
 * detectAll이 Adapter[]를 돌려주는 DynamicAdapter 계약이다.
 * 실제 탐색은 7단계에서 구현한다.
 */
import type { Adapter } from '../../adapter';
import type { ScanContext } from '../../context';

export interface DynamicAdapter {
  id: 'tier3';
  detectAll(ctx: ScanContext): Promise<Adapter[]>;
}

export const tier3Adapter: DynamicAdapter = {
  id: 'tier3',
  async detectAll(_ctx: ScanContext): Promise<Adapter[]> {
    // TODO(7단계)
    return [];
  },
};
