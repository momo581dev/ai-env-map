/**
 * Tier 3 도구 skill 링크 프로파일 판정(10단계 보강, design.md 3절 "Tier 3").
 *
 * - "공유 저장소 symlink만 있는 도구"를 판별한다: 루트 1단계가 skills/ 하나뿐인지,
 *   skills/ 항목이 공유 저장소(`~/.agents/skills`·`~/.ai/skills`) 아래 symlink인지.
 * - SafeFs의 readDir·lstat·resolveLink만 쓴다(파일을 열지 않는다, 6절).
 * - readDir는 이름만 본다. .DS_Store는 macOS 잡파일이라 무시한다.
 * - 끊어진·루프 symlink는 링크로 인정하지 않는다(별도 경보는 tier3에 없다).
 * - sharedStoreId는 shared 어댑터(store/index.ts)와 같은 storeNodeId 규칙으로
 *   계산해 동일 노드를 가리킨다.
 */
import { join } from 'node:path';
import type { Tier3Profile } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import { storeNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';

/** 홈 기준 공유 skill 저장소 루트. shared 어댑터와 같은 목록이다. */
const SHARED_SKILL_ROOTS = ['.agents/skills', '.ai/skills'] as const;

/** 프로파일 판정 결과. linkedStores는 linksTo 엣지(evidence)를 만드는 근거다. */
export interface Tier3ProfileInspection {
  profile: Tier3Profile;
  /** storeId → 공유 저장소로 링크된 skills/ 항목 DisplayPath 목록. */
  linkedStores: Map<string, string[]>;
}

/** .DS_Store는 무시 대상이다. */
function visible<T extends { name: string }>(entries: readonly T[]): T[] {
  return entries.filter((e) => e.name !== '.DS_Store');
}

/**
 * 공유 저장소 루트별 결정적 store ID. 존재하지 않는(또는 끊어진·루프인)
 * 루트는 포함하지 않는다 — shared 어댑터가 해당 store 노드를 안 만들기 때문.
 */
async function sharedStoreRoots(ctx: ScanContext): Promise<{ id: string; realAbs: string }[]> {
  const out: { id: string; realAbs: string }[] = [];
  for (const rel of SHARED_SKILL_ROOTS) {
    const rootAbs = join(ctx.home, rel);
    const link = await ctx.fs.resolveLink(rootAbs);
    if (link.broken || link.loop) continue;
    const realAbs = link.realPath ?? rootAbs;
    out.push({ id: storeNodeId(toDisplay(realAbs, ctx)), realAbs });
  }
  return out;
}

/**
 * Tier 3 도구 루트 하나를 판정한다.
 * - onlySkillsDir: 루트 1단계(경 .DS_Store)가 `skills` 하나뿐.
 * - linkedToShared: skills/ 항목(경 .DS_Store)이 전부 공유 저장소 아래
 *   symlink면 'all', 일부면 'some', 없으면 'none'. 빈 skills/는 'none'.
 * - sharedStoreId: 'all'일 때만 채운다. 여러 저장소에 걸리면(극히 드묾)
 *   ID 사전순 첫 값으로 결정적으로 고른다.
 */
export async function inspectTier3Profile(ctx: ScanContext, dirAbs: string, skillsAbs: string): Promise<Tier3ProfileInspection> {
  const rootRes = await ctx.fs.readDir(dirAbs);
  const rootEntries = rootRes.ok ? visible(rootRes.value) : [];
  const onlySkillsDir = rootEntries.length === 1 && rootEntries[0]?.name === 'skills';

  const linkedStores = new Map<string, string[]>();
  let linkedToShared: Tier3Profile['linkedToShared'] = 'none';
  const skillsRes = await ctx.fs.readDir(skillsAbs);
  if (skillsRes.ok) {
    const entries = visible(skillsRes.value);
    const roots = await sharedStoreRoots(ctx);
    let linked = 0;
    for (const entry of entries) {
      if (!entry.isSymlink) continue;
      const entryAbs = join(skillsAbs, entry.name);
      const link = await ctx.fs.resolveLink(entryAbs);
      if (link.broken || link.loop || link.realPath === undefined) continue;
      const hit = roots.find((r) => link.realPath!.startsWith(`${r.realAbs}/`));
      if (hit === undefined) continue;
      linked += 1;
      const files = linkedStores.get(hit.id) ?? [];
      files.push(toDisplay(entryAbs, ctx));
      linkedStores.set(hit.id, files);
    }
    linkedToShared = entries.length > 0 ? (linked === entries.length ? 'all' : linked > 0 ? 'some' : 'none') : 'none';
  }

  const sharedStoreId =
    linkedToShared === 'all' ? [...linkedStores.keys()].sort()[0] : undefined;
  return {
    profile: { onlySkillsDir, linkedToShared, ...(sharedStoreId !== undefined ? { sharedStoreId } : {}) },
    linkedStores,
  };
}
