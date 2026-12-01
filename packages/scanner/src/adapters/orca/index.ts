/**
 * Orca 오케스트레이터 어댑터(Tier 1).
 *
 * Orca는 설정 파일이 없어 흔적으로 추론한다(design.md 3절). 실제 추론은
 * 7단계에서 구현한다.
 */
import { stubAdapter } from '../../adapter';

export const orcaAdapter = stubAdapter('orca', 1, 'Orca');
