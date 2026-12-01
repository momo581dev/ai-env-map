/**
 * 링커 교차 판정 ⑤: 프로젝트 겹침(design.md 3절 "범위(scope)").
 *
 * - 노드 병합(같은 id)은 이미 이뤄져 있고, 여기서는 프로젝트 값 우선 필드만
 *   보정한다. v1 대상은 PluginNode.enabled뿐이다.
 * - 링커는 어댑터별 원래 값을 모르므로 runner가 출력에 scope를 붙여 넘긴다
 *   (ScopedOutput). project 출력의 PluginNode.enabled가 boolean이고 그 노드의
 *   occurrences에 project 계열 배지가 있으면 병합 노드의 enabled를 덮어쓴다.
 * - 다른 필드는 손대지 않는다.
 */
import type { AdapterOutput, ScanContext } from '../context';
import type { LinkerState } from './state';

/** scope가 붙은 어댑터 출력. runner가 link()에 넘기는 단위다. */
export interface ScopedOutput {
  scope: 'global' | 'project';
  output: AdapterOutput;
}

function hasProjectBadge(node: { occurrences: { badge: string }[] }): boolean {
  return node.occurrences.some((o) => o.badge === 'project' || o.badge === 'project-local');
}

/** project 출력의 PluginNode.enabled(boolean)를 병합 노드에 덮어쓴다. */
export function applyProjectOverlay(state: LinkerState, outputs: ScopedOutput[], _ctx: ScanContext): void {
  for (const { scope, output } of outputs) {
    if (scope !== 'project') continue;
    for (const node of output.nodes) {
      if (node.kind !== 'plugin') continue;
      if (typeof node.enabled !== 'boolean' || !hasProjectBadge(node)) continue;
      const merged = state.nodes.get(node.id);
      if (merged?.kind === 'plugin') merged.enabled = node.enabled;
    }
  }
}
