/**
 * `~/.agents/.skill-lock.json` 읽기·파싱(7b단계).
 *
 * - `skills.<이름>` 항목에서 source·sourceType·sourceUrl·updatedAt만 남긴다.
 *   `dismissed`, `lastSelectedAgents`, `skillFolderHash`, `installedAt` 등
 *   나머지 키는 읽지도 저장하지도 않는다(design.md 6절 비밀값 비저장).
 * - sourceUrl은 표시용으로 정제한다(userinfo·query 값 제거).
 * - 파일이 없으면 undefined(오류 아님), 읽기 실패는 ScanError,
 *   파싱 실패는 ScanError(PARSE) + parse-error 경고다.
 */
import type { PathRef } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toDisplay } from '../../core/paths';
import type { ParseRes } from '../../core/parsers';
import { parseJsonc } from '../../core/parsers';
import { sanitizeUrl } from '../../core/redact';

/** lockfile에서 남긴 skill 항목 정보(SkillNode.lock과 같은 모양). */
export interface SkillLockEntry {
  source?: string;
  sourceType?: string;
  sourceUrl?: string;
  updatedAt?: string;
}

/** readSkillLock 결과. 파일이 있으면 pathRef는 항상 채운다. */
export interface SkillLock {
  pathRef: PathRef;
  map: Map<string, SkillLockEntry>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function pickString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** lock 항목 하나를 화이트리스트로 투영한다. */
function projectEntry(raw: Record<string, unknown>): SkillLockEntry {
  const source = pickString(raw['source']);
  const sourceType = pickString(raw['sourceType']);
  const sourceUrl = pickString(raw['sourceUrl']);
  const updatedAt = pickString(raw['updatedAt']);
  return {
    ...(source !== undefined ? { source } : {}),
    ...(sourceType !== undefined ? { sourceType } : {}),
    ...(sourceUrl !== undefined ? { sourceUrl: sanitizeUrl(sourceUrl) } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

/**
 * lockfile 본문을 파싱해 `이름 → 항목` 지도를 만든다.
 * 빈 파일이거나 `skills` 키가 없거나 객체가 아니면 빈 지도다(오류 아님).
 */
export function parseSkillLock(text: string): ParseRes<Map<string, SkillLockEntry>> {
  const parsed = parseJsonc(text);
  if (!parsed.ok) return parsed;
  const root = parsed.value;
  if (!isRecord(root) || !isRecord(root['skills'])) return { ok: true, value: new Map() };
  const map = new Map<string, SkillLockEntry>();
  for (const [name, entry] of Object.entries(root['skills'])) {
    if (!isRecord(entry)) continue;
    map.set(name, projectEntry(entry));
  }
  return { ok: true, value: map };
}

/** dirName 우선, 없으면 frontmatterName으로 lock 항목을 찾는다. */
export function lockEntryFor(
  map: Map<string, SkillLockEntry>,
  dirName: string,
  frontmatterName?: string,
): SkillLockEntry | undefined {
  return map.get(dirName) ?? (frontmatterName !== undefined ? map.get(frontmatterName) : undefined);
}

/**
 * lockfile을 읽어 PathRef와 화이트리스트 지도를 만든다.
 * 파일이 없으면 undefined. 실패해도 빈 지도를 돌려 skill 스캔은 계속한다.
 */
export async function readSkillLock(ctx: ScanContext, emitter: Emitter, storeId: string, lockAbs: string): Promise<SkillLock | undefined> {
  const stat = await ctx.fs.lstat(lockAbs);
  if (!stat) return undefined;
  const link = await ctx.fs.resolveLink(lockAbs);
  const display = toDisplay(lockAbs, ctx);
  const pathRef: PathRef = { path: display, realPath: toDisplay(link.realPath ?? lockAbs, ctx), isSymlink: link.isSymlink };
  const text = await ctx.fs.readText(lockAbs);
  if (!text.ok) {
    if (text.error.code !== 'ENOENT') {
      emitter.error({ adapter: 'shared', path: display, code: toScanErrorCode(text.error.code), reason: 'skill lockfile을 읽지 못했습니다' });
    }
    return { pathRef, map: new Map() };
  }
  const parsed = parseSkillLock(text.value);
  if (!parsed.ok) {
    const { line, column } = parsed.error;
    emitter.error({
      adapter: 'shared',
      path: display,
      code: 'PARSE',
      ...(line !== undefined ? { line } : {}),
      ...(column !== undefined ? { column } : {}),
      reason: 'skill lockfile을 해석하지 못했습니다',
    });
    emitter.warn({
      kind: 'parse-error',
      severity: 'warning',
      message: `skill lockfile을 해석하지 못했습니다: ${display}`,
      nodeIds: [storeId],
      evidence: [{ file: display, ...(line !== undefined ? { line } : {}) }],
    });
    return { pathRef, map: new Map() };
  }
  return { pathRef, map: parsed.value };
}
