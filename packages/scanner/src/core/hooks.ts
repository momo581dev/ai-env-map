/**
 * hook 명령의 관리 주체 판별(design.md 5절 "hook").
 *
 * 관리 주체는 마커로만 판별하고, 입력 명령 문자열은 반환값·로그 어디에도
 * 남기지 않는다(design.md 5절: 명령 원문은 저장하지 않는다).
 */
import type { HookManager } from '@ai-env/schema';

/** Orca hook 흔적 마커. */
const ORCA_MARKERS: readonly string[] = ['ORCA_AGENT_HOOK_', '.orca/agent-hooks'];

/** hook 명령이 Orca 에이전트 hook을 참조하는지 판별한다. */
export function detectOrcaHookRef(command: string): boolean {
  return ORCA_MARKERS.some((marker) => command.includes(marker));
}

/**
 * hook 명령의 관리 주체를 판별한다.
 * `KMUX_MANAGED_` → kmux, `USAGE_BAR_MANAGED_` → usage-bar,
 * Orca 마커 → orca, 그 외 → user.
 */
export function classifyHookManager(command: string): HookManager {
  if (command.includes('KMUX_MANAGED_')) return 'kmux';
  if (command.includes('USAGE_BAR_MANAGED_')) return 'usage-bar';
  if (detectOrcaHookRef(command)) return 'orca';
  return 'user';
}
