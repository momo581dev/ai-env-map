/**
 * Tier 2 어댑터 묶음(MCP·지침만 읽는다).
 */
import { cursorAdapter } from './cursor';
import { geminiAdapter } from './gemini';
import { antigravityAdapter } from './antigravity';
import { vscodeAdapter } from './vscode';
import { claudeDesktopAdapter } from './claude-desktop';
import type { Adapter } from '../../adapter';

export const tier2Adapters: Adapter[] = [
  cursorAdapter,
  geminiAdapter,
  antigravityAdapter,
  vscodeAdapter,
  claudeDesktopAdapter,
];
