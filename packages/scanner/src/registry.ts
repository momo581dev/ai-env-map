/**
 * 기본 어댑터·동적 어댑터·공유 저장소 스캐너 등록소.
 *
 * 순서는 결과 카드 배치와 무관하지만 결정적이어야 한다(같은 입력이면
 * 항상 같은 순서).
 */
import { claudeCodeAdapter } from './adapters/claude-code';
import { opencodeAdapter } from './adapters/opencode';
import { codexAdapter } from './adapters/codex';
import { orcaAdapter } from './adapters/orca';
import { tier2Adapters } from './adapters/tier2';
import { tier3Adapter } from './adapters/tier3';
import { scanShared } from './adapters/shared';
import type { Adapter } from './adapter';

/** 고정 Tier 1·2 어댑터(claude-code, opencode, codex, orca, tier2 5개). */
export function defaultAdapters(): Adapter[] {
  return [claudeCodeAdapter, opencodeAdapter, codexAdapter, orcaAdapter, ...tier2Adapters];
}

/** 탐색 결과에 따라 여러 Adapter를 만드는 동적 어댑터. */
export const dynamicAdapters = [tier3Adapter];

/** 공유 저장소 스캐너(Adapter가 아니므로 별도 목록으로 관리한다). */
export const sharedScanners = [scanShared];
