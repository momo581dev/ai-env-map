/**
 * skills 디렉터리 1단계 스캔(design.md 4절 skill, 6절 "본문 비저장").
 *
 * - readDir 1단계만 하고 재귀하지 않는다.
 * - `.`으로 시작하는 엔트리는 includeHidden일 때만 포함한다(hidden: true).
 * - 끊어진·순환 symlink는 broken-symlink 경고만 내고 노드를 만들지 않는다.
 * - SKILL.md가 없는 디렉터리는 노드·경고 없이 건너뛴다.
 * - 디렉터 자체가 없으면(ENOENT·ENOTDIR) 오류 없이 빈 결과다. EACCES 등
 *   다른 읽기 실패만 ScanError로 남긴다.
 * - skill 본문은 저장하지 않고 frontmatter의 name과 description(500자 절단)만 쓴다.
 */
import { join } from 'node:path';
import type { ErrorCode, OriginBadge, PathRef, ScopeKind, ToolId } from '@ai-env/schema';
import type { AdapterOutput, ScanContext } from '../context';
import { createEmitter } from './emitter';
import { skillNodeId } from './ids';
import { tildify, toDisplay } from './paths';
import { parseFrontmatter } from './parsers';
import type { FsErrorCode } from './safe-fs';

/** scanSkillsDir 옵션. */
export interface ScanSkillsOptions {
  owner: ToolId;
  /** 소유 도구 카드의 노드 ID(엣지 from). */
  ownerNodeId: string;
  scope: ScopeKind;
  badge: OriginBadge;
  via?: string;
  includeHidden?: boolean;
}

/** description 절단 상한(design.md 6절: 설명만 저장). */
const MAX_DESCRIPTION = 500;

/** safe-fs 오류 코드를 스키마 ErrorCode로 사상한다(ENOTDIR은 UNKNOWN). */
function toErrorCode(code: FsErrorCode): ErrorCode {
  return code === 'ENOTDIR' ? 'UNKNOWN' : code;
}

/** symlink 원본(raw)에서 홈 치환만 한 DisplayPath. 상대 원문은 그대로 둔다. */
function linkTargetDisplay(raw: string, ctx: Pick<ScanContext, 'home' | 'homeReal'>): string {
  return raw.startsWith('/') ? tildify(raw, ctx.home, ctx.homeReal) : raw;
}

/**
 * 한 skills 디렉터리를 스캔한다. 재귀하지 않으므로 하위 `skills/`가 필요하면
 * 호출자가 디렉터리를 찾아 다시 호출한다.
 */
export async function scanSkillsDir(ctx: ScanContext, dirAbs: string, o: ScanSkillsOptions): Promise<AdapterOutput> {
  const emitter = createEmitter();
  const dirRes = await ctx.fs.readDir(dirAbs);
  if (!dirRes.ok) {
    // skills/ 부재(ENOENT·ENOTDIR)는 오류가 아니라 빈 결과다(플러그인 등 호출자).
    if (dirRes.error.code !== 'ENOENT' && dirRes.error.code !== 'ENOTDIR') {
      emitter.error({
        adapter: o.owner,
        path: toDisplay(dirAbs, ctx),
        reason: `skills 디렉터리를 읽지 못했습니다 (${dirRes.error.reason})`,
        code: toErrorCode(dirRes.error.code),
      });
    }
    return emitter.output();
  }

  for (const entry of dirRes.value) {
    const hidden = entry.name.startsWith('.');
    if (hidden && !o.includeHidden) continue;

    const entryAbs = join(dirAbs, entry.name);
    const entryDisplay = toDisplay(entryAbs, ctx);
    const link = await ctx.fs.resolveLink(entryAbs);

    if (link.broken || link.loop) {
      emitter.warn({
        kind: 'broken-symlink',
        severity: 'warning',
        message: link.loop ? `symlink 루프: ${entryDisplay}` : `끊어진 symlink: ${entryDisplay}`,
        nodeIds: [],
        evidence: [{ file: entryDisplay }],
      });
      continue;
    }

    const targetAbs = link.realPath ?? entryAbs;
    const realDisplay = toDisplay(targetAbs, ctx);
    const skillMdAbs = join(targetAbs, 'SKILL.md');
    const skillMd = await ctx.fs.lstat(skillMdAbs);
    if (!skillMd || !(skillMd.isFile || skillMd.isSymlink)) continue;

    const textRes = await ctx.fs.readText(skillMdAbs);
    if (!textRes.ok) {
      emitter.error({
        adapter: o.owner,
        path: toDisplay(skillMdAbs, ctx),
        reason: `SKILL.md를 읽지 못했습니다 (${textRes.error.reason})`,
        code: toErrorCode(textRes.error.code),
      });
      continue;
    }

    const parsed = parseFrontmatter(textRes.value);
    let frontmatterName: string | undefined;
    let description: string | undefined;
    if (parsed.ok) {
      const data = parsed.value.data;
      const name = data?.['name'];
      if (typeof name === 'string' && name.length > 0) frontmatterName = name;
      const desc = data?.['description'];
      if (typeof desc === 'string') description = desc.slice(0, MAX_DESCRIPTION);
    } else {
      emitter.warn({
        kind: 'parse-error',
        severity: 'warning',
        message: `SKILL.md frontmatter를 해석하지 못했습니다: ${entryDisplay}`,
        nodeIds: [skillNodeId(realDisplay)],
        evidence: [{ file: toDisplay(skillMdAbs, ctx) }],
      });
    }

    const nodeId = skillNodeId(realDisplay);
    const pathRef: PathRef = {
      path: entryDisplay,
      realPath: realDisplay,
      isSymlink: link.isSymlink,
      ...(link.isSymlink && link.raw !== undefined ? { linkTarget: linkTargetDisplay(link.raw, ctx) } : {}),
    };

    emitter.addNode({
      id: nodeId,
      kind: 'skill',
      name: frontmatterName ?? entry.name,
      ...(description !== undefined ? { description } : {}),
      realPath: realDisplay,
      dirName: entry.name,
      ...(frontmatterName !== undefined ? { frontmatterName } : {}),
      hidden,
      occurrences: [
        {
          tool: o.owner,
          scope: o.scope,
          badge: o.badge,
          ...(o.via !== undefined ? { via: o.via } : {}),
          path: pathRef,
          evidence: [{ file: entryDisplay }],
        },
      ],
      warningIds: [],
    });

  emitter.addEdge({ kind: 'contains', from: o.ownerNodeId, to: nodeId, confidence: 'confirmed', evidence: [{ file: entryDisplay }] });

  if (link.isSymlink) {
    emitter.addEdge({ kind: 'linksTo', from: o.ownerNodeId, to: nodeId, confidence: 'confirmed', evidence: [{ file: entryDisplay }] });
  }
  }

  return emitter.output();
}
