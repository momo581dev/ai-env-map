/**
 * 링커 교차 판정: 기본 skill 탐색 경로(readsFrom).
 *
 * - opencode·Codex는 공식 문서상 `~/.agents/skills`를 직접 읽고, opencode는
 *   `~/.claude/skills`도 읽는다(core/native-skill-roots.ts 참고). symlink가
 *   없어도 도구 → 저장소/도구 관계를 `readsFrom` 엣지로 남긴다.
 * - from 도구 노드가 없거나 installed가 아니면 건너뛴다. 대상이 없으면
 *   (skills 저장소 노드 없음, 대상 도구 디렉터 없음) 건너뛴다.
 * - 같은 id 엣지가 이미 있으면 evidence를 합치고 confidence는 높은 쪽을
 *   유지한다(링커 병합 규칙과 같다).
 */
import { join } from 'node:path';
import { edgeId, type Confidence } from '@ai-env/schema';
import type { ScanContext } from '../context';
import { NATIVE_SKILL_ROOTS, type NativeSkillRoot } from '../core/native-skill-roots';
import { toDisplay } from '../core/paths';
import { mergeEvidence, type LinkerState } from './state';

/** confidence 우선순위. 같은 id 엣지 병합 시 높은 쪽을 유지한다. */
const RANK: Record<Confidence, number> = { confirmed: 3, possible: 2, inferred: 1 };

/** 대상이 디렉터인지. symlink면 끊어짐·루프를 확인한 뒤 realPath를 본다. */
async function isDirResolved(ctx: ScanContext, abs: string): Promise<boolean> {
  const stat = await ctx.fs.lstat(abs);
  if (!stat) return false;
  if (stat.isDirectory) return true;
  if (!stat.isSymlink) return false;
  const link = await ctx.fs.resolveLink(abs);
  if (link.broken || link.loop) return false;
  const real = await ctx.fs.lstat(link.realPath ?? abs);
  return real !== null && real.isDirectory;
}

/** 탐색 경로와 같은 skills 저장소 노드의 id. 없으면 undefined. */
function skillsStoreId(state: LinkerState, display: string): string | undefined {
  for (const node of state.nodes.values()) {
    if (node.kind === 'shared-store' && node.storeKind === 'skills' && node.root.path === display) return node.id;
  }
  return undefined;
}

/**
 * NATIVE_SKILL_ROOTS 항목마다 `readsFrom` 엣지를 만든다. state를 직접 갱신한다.
 */
export async function linkNativeSkillRoots(
  state: LinkerState,
  ctx: ScanContext,
  roots: readonly NativeSkillRoot[] = NATIVE_SKILL_ROOTS,
): Promise<void> {
  for (const root of roots) {
    const fromId = `tool:${root.tool}`;
    const from = state.nodes.get(fromId);
    if (from?.kind !== 'tool' || from.status !== 'installed') continue;

    const abs = join(ctx.home, root.rel);
    const display = toDisplay(abs, ctx);
    let to: string | undefined;
    if (root.target.kind === 'shared-store') {
      to = skillsStoreId(state, display);
    } else {
      const target = state.nodes.get(`tool:${root.target.toolId}`);
      if (target?.kind === 'tool' && target.status === 'installed' && (await isDirResolved(ctx, abs))) {
        to = target.id;
      }
    }
    if (to === undefined || to === fromId) continue;

    const evidence = [{ file: display, note: '기본 탐색 경로(공식 문서 기준)' }];
    const id = edgeId('readsFrom', fromId, to);
    const existing = state.edges.get(id);
    if (existing) {
      existing.evidence = mergeEvidence(existing.evidence, evidence);
      if (RANK[root.confidence] > RANK[existing.confidence]) existing.confidence = root.confidence;
      continue;
    }
    state.edges.set(id, {
      id,
      kind: 'readsFrom',
      from: fromId,
      to,
      confidence: root.confidence,
      evidence,
      detail: { searchPath: display },
    });
  }
}
