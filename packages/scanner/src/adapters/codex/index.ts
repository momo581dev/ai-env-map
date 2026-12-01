/**
 * Codex CLI 어댑터(Tier 1, TOML). 실제 파싱은 6단계에서 구현한다.
 */
import { stubAdapter } from '../../adapter';

export const codexAdapter = stubAdapter('codex', 1, 'Codex CLI', true);
