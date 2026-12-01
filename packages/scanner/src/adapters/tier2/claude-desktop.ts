/**
 * Claude Desktop 어댑터(Tier 2, MCP·지침만). 실제 파싱은 7단계에서 구현한다.
 */
import { stubAdapter } from '../../adapter';

export const claudeDesktopAdapter = stubAdapter('claude-desktop', 2, 'Claude Desktop');
