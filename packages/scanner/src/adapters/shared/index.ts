/**
 * 공유 저장소 스캔(7b단계, design.md 3절 "공유 저장소"). 전역만 스캔한다.
 *
 * - `~/.agents/skills/`이 있으면 SharedStoreNode(skills) + skill 노드들
 *   (badge 'shared'). `~/.agents/.skill-lock.json`이 있으면 화이트리스트
 *   항목만 SkillNode.lock에 채운다(다른 키는 무시).
 * - `~/.ai/AGENTS.md`가 있으면 SharedStoreNode(instructions, 루트 `~/.ai`)
 *   + instruction 노드, store → instruction `contains`.
 * - `~/.ai/skills/`(D4)가 있으면 두 번째 skills 저장소. 없으면 아무것도 안 함.
 * - 존재하지 않는 경로(ENOENT)는 조용히 건너뛴다.
 * - 도구가 아니라 ToolNode를 만들지 않고, 오류는 ToolId 'shared'로 귀속한다.
 */
import { join } from 'node:path';
import type { PathRef, SharedStoreNode, ToolId } from '@ai-env/schema';
import type { AdapterOutput, ScanContext } from '../../context';
import type { ScanScope } from '../../adapter';
import { createEmitter, type Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { storeNodeId } from '../../core/ids';
import { readInstruction } from '../../core/instructions';
import { emptyOutput } from '../../core/merge';
import { tildify, toDisplay } from '../../core/paths';
import { scanSkillsDir } from '../../core/skills';
import { lockEntryFor, readSkillLock, type SkillLock } from './lock';

const OWNER: ToolId = 'shared';

/** 디렉터(또는 그 symlink)가 존재하는지. */
async function isDir(ctx: ScanContext, abs: string): Promise<boolean> {
  const stat = await ctx.fs.lstat(abs);
  return stat !== null && (stat.isDirectory || stat.isSymlink);
}

/** 저장소 루트 PathRef와 결정적 store id. 끊어진·루프 symlink면 undefined. */
async function storeRef(ctx: ScanContext, rootAbs: string): Promise<{ id: string; pathRef: PathRef } | undefined> {
  const link = await ctx.fs.resolveLink(rootAbs);
  if (link.broken || link.loop) return undefined;
  const realDisplay = toDisplay(link.realPath ?? rootAbs, ctx);
  const pathRef: PathRef = {
    path: toDisplay(rootAbs, ctx),
    realPath: realDisplay,
    isSymlink: link.isSymlink,
    ...(link.isSymlink && link.raw !== undefined
      ? { linkTarget: link.raw.startsWith('/') ? tildify(link.raw, ctx.home, ctx.homeReal) : link.raw }
      : {}),
  };
  return { id: storeNodeId(realDisplay), pathRef };
}

function storeNode(kind: SharedStoreNode['storeKind'], name: string, ref: { id: string; pathRef: PathRef }, lockfile?: PathRef): SharedStoreNode {
  return {
    id: ref.id,
    kind: 'shared-store',
    name,
    storeKind: kind,
    root: ref.pathRef,
    ...(lockfile !== undefined ? { lockfile } : {}),
    occurrences: [
      { tool: OWNER, scope: 'global', badge: 'shared', path: ref.pathRef, evidence: [{ file: ref.pathRef.path }] },
    ],
    warningIds: [],
  };
}

/** skills 저장소 하나(`skills/` 디렉터리)를 스캔한다. */
async function scanSkillsStore(ctx: ScanContext, emitter: Emitter, dirAbs: string, name: string, lockAbs?: string): Promise<void> {
  if (!(await isDir(ctx, dirAbs))) return;
  const ref = await storeRef(ctx, dirAbs);
  if (!ref) return;
  const lock: SkillLock | undefined = lockAbs !== undefined ? await readSkillLock(ctx, emitter, ref.id, lockAbs) : undefined;
  emitter.addNode(storeNode('skills', name, ref, lock?.pathRef));
  const out = await scanSkillsDir(ctx, dirAbs, { owner: OWNER, ownerNodeId: ref.id, scope: 'global', badge: 'shared' });
  // 같은 id를 emitter에 다시 add하면 occurrences만 병합되므로 lock은 직접 채운다.
  for (const node of out.nodes) {
    if (node.kind !== 'skill') continue;
    const entry = lock ? lockEntryFor(lock.map, node.dirName, node.frontmatterName) : undefined;
    emitter.addNode(entry !== undefined ? { ...node, lock: entry } : node);
  }
  for (const edge of out.edges) emitter.addEdge(edge);
  for (const warning of out.warnings) emitter.warn(warning);
  for (const error of out.errors) emitter.error(error);
}

/** `~/.ai` 지침 저장소(AGENTS.md가 있을 때만). */
async function scanInstructionsStore(ctx: ScanContext, emitter: Emitter): Promise<void> {
  const aiAbs = join(ctx.home, '.ai');
  const agentsAbs = join(aiAbs, 'AGENTS.md');
  const stat = await ctx.fs.lstat(agentsAbs);
  if (!stat || (!stat.isFile && !stat.isSymlink)) return;
  const ref = await storeRef(ctx, aiAbs);
  if (!ref) return;
  emitter.addNode(storeNode('instructions', '공유 지침', ref));
  const res = await readInstruction(ctx, agentsAbs, 'agents-md', { tool: OWNER, scope: 'global', badge: 'shared' });
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({ adapter: OWNER, path: toDisplay(agentsAbs, ctx), code: toScanErrorCode(res.error.code), reason: '지침 파일을 읽지 못했습니다' });
    }
    return;
  }
  emitter.addNode(res.value);
  emitter.addEdge({
    kind: 'contains',
    from: ref.id,
    to: res.value.id,
    confidence: 'confirmed',
    evidence: [{ file: toDisplay(agentsAbs, ctx) }],
  });
}

/** 공유 저장소 전체. project scope이면 빈 출력을 돌려준다. */
export async function scanShared(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
  if (scope.kind !== 'global') return emptyOutput();
  const emitter = createEmitter();
  await scanSkillsStore(
    ctx,
    emitter,
    join(ctx.home, '.agents', 'skills'),
    '공유 skill 저장소',
    join(ctx.home, '.agents', '.skill-lock.json'),
  );
  await scanInstructionsStore(ctx, emitter);
  await scanSkillsStore(ctx, emitter, join(ctx.home, '.ai', 'skills'), '공유 skill 저장소(~/.ai)');
  return emitter.output();
}
