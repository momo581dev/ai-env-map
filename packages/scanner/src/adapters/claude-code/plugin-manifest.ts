/**
 * 플러그인 매니페스트(plugin.json) 읽기.
 *
 * - `.claude-plugin/plugin.json`을 먼저 보고, 없으면 루트 `plugin.json`을 본다.
 * - 매니페스트가 없어도 기본 dirs로 구성요소를 읽을 수 있다(location 'none').
 * - 매니페스트 필드가 상대경로 문자열이면 dirs를 그 값으로 대체하고,
 *   배열·객체면 기본값을 유지하며 formatNotes에 기록한다.
 */
import { join } from 'node:path';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { parseJsonc } from '../../core/parsers';
import { toDisplay } from '../../core/paths';

const ADAPTER_ID = 'claude-code';

/** description 절단 상한(design.md 6절: 설명만 저장). */
const MAX_DESCRIPTION = 500;

/** 매니페스트가 지정하는 구성요소 상대경로. */
export interface ManifestDirs {
  skills: string;
  agents: string;
  hooks: string;
  mcp: string;
}

/** 매니페스트 위치별 기본 상대경로. */
export const DEFAULT_DIRS: ManifestDirs = {
  skills: 'skills',
  agents: 'agents',
  hooks: 'hooks/hooks.json',
  mcp: '.mcp.json',
};

export interface PluginManifest {
  location: '.claude-plugin' | 'root' | 'none';
  /** 매니페스트 파일의 DisplayPath. 없으면 생략. */
  path?: string;
  name?: string;
  description?: string;
  version?: string;
  dirs: ManifestDirs;
  formatNotes: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/**
 * 매니페스트의 상대경로 문자열 필드를 dirs에 반영한다.
 * 배열·객체(또는 비어 있는 문자열)이면 기본값을 유지하고 formatNotes에 남긴다.
 */
function applyDirField(dirs: ManifestDirs, notes: string[], data: Record<string, unknown>, field: keyof ManifestDirs, jsonKey: string): void {
  const v = data[jsonKey];
  if (typeof v === 'string' && v !== '') {
    dirs[field] = v;
    return;
  }
  if (v !== undefined) notes.push(`매니페스트 필드 형식 확인 필요: ${jsonKey}`);
}

interface ManifestFile {
  data: Record<string, unknown>;
  display: string;
  location: '.claude-plugin' | 'root';
}

/**
 * 매니페스트 파일 하나를 읽고 JSONC로 파싱한다.
 * ENOENT는 undefined(오류 아님), 읽기·파싱 실패는 ScanError + parse-error 경고.
 */
async function readAt(ctx: ScanContext, emitter: Emitter | undefined, abs: string, location: '.claude-plugin' | 'root'): Promise<ManifestFile | undefined> {
  const display = toDisplay(abs, ctx);
  const res = await ctx.fs.readText(abs);
  if (!res.ok) {
    if (emitter !== undefined && res.error.code !== 'ENOENT') {
      emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: `플러그인 매니페스트를 읽지 못했습니다 (${res.error.reason})` });
    }
    return undefined;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    if (emitter !== undefined) {
      emitter.error({ adapter: ADAPTER_ID, path: display, code: 'PARSE', ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}), ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}), reason: '플러그인 매니페스트를 해석하지 못했습니다' });
      emitter.warn({ kind: 'parse-error', severity: 'warning', message: `플러그인 매니페스트를 해석하지 못했습니다: ${display}`, nodeIds: [], evidence: [{ file: display }] });
    }
    return undefined;
  }
  if (!isRecord(parsed.value)) return undefined;
  return { data: parsed.value, display, location };
}

/**
 * 플러그인 디렉터리의 매니페스트를 찾는다.
 * installPathAbs가 없으면 기본 dirs의 'none' 매니페스트를 돌려준다.
 */
export async function readManifest(ctx: ScanContext, installPathAbs: string | undefined, emitter?: Emitter): Promise<PluginManifest> {
  if (installPathAbs === undefined) return { location: 'none', dirs: { ...DEFAULT_DIRS }, formatNotes: [] };
  const found =
    (await readAt(ctx, emitter, join(installPathAbs, '.claude-plugin', 'plugin.json'), '.claude-plugin')) ??
    (await readAt(ctx, emitter, join(installPathAbs, 'plugin.json'), 'root'));
  if (found === undefined) return { location: 'none', dirs: { ...DEFAULT_DIRS }, formatNotes: [] };

  const dirs: ManifestDirs = { ...DEFAULT_DIRS };
  const notes: string[] = [];
  applyDirField(dirs, notes, found.data, 'skills', 'skills');
  applyDirField(dirs, notes, found.data, 'agents', 'agents');
  applyDirField(dirs, notes, found.data, 'hooks', 'hooks');
  applyDirField(dirs, notes, found.data, 'mcp', 'mcpServers');
  const name = asString(found.data['name']);
  const version = asString(found.data['version']);
  const description = typeof found.data['description'] === 'string' ? found.data['description'].slice(0, MAX_DESCRIPTION) : undefined;
  return {
    location: found.location,
    path: found.display,
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(version !== undefined ? { version } : {}),
    dirs,
    formatNotes: notes,
  };
}
