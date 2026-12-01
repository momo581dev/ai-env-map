/**
 * 링커 교차 판정 ②: skill 중복(design.md 5절).
 *
 * - skill 노드는 realPath 기반 id로 이미 같은 실체가 병합돼 있다.
 * - 같은 표시 이름(frontmatterName ?? dirName, 대소문자 구분)인데 id가 다른
 *   skill이 2개 이상이면 skill-duplicate 경고를 남긴다.
 */
import type { AnyNode, SkillNode } from '@ai-env/schema';
import type { ScanContext } from '../context';
import { compareStrings, pushWarning, type LinkerState } from './state';

/** 중복 판정 기준 표시 이름. */
function displayName(node: SkillNode): string {
  return node.frontmatterName ?? node.dirName;
}

/** 표시 이름별로 skill 노드를 묶는다. */
function groupByDisplayName(state: LinkerState): Map<string, SkillNode[]> {
  const groups = new Map<string, SkillNode[]>();
  for (const node of state.nodes.values()) {
    if (node.kind !== 'skill') continue;
    const key = displayName(node);
    const list = groups.get(key) ?? [];
    list.push(node);
    groups.set(key, list);
  }
  return groups;
}

/** 같은 표시 이름의 skill이 여러 위치에 있으면 skill-duplicate 경고를 남긴다. */
export function warnSkillDuplicates(state: LinkerState, _ctx: ScanContext): void {
  const groups = groupByDisplayName(state);
  for (const [name, skills] of [...groups.entries()].sort((a, b) => compareStrings(a[0], b[0]))) {
    if (skills.length < 2) continue;
    const nodeIds = skills.map((s) => s.id).sort(compareStrings);
    pushWarning(state, {
      kind: 'skill-duplicate',
      severity: 'warning',
      message: `같은 이름의 skill '${name}'이 서로 다른 위치에 있습니다`,
      nodeIds,
      evidence: nodeIds.flatMap((id) => {
        const node = state.nodes.get(id);
        return node?.kind === 'skill' ? [{ file: node.realPath }] : [];
      }),
    });
  }
}
