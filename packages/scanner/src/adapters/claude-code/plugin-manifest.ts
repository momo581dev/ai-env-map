/**
 * 플러그인 매니페스트(plugin.json) 읽기 — 필드별 규칙(3b 단계).
 *
 * - `.claude-plugin/plugin.json`을 먼저 보고, 없으면 루트 `plugin.json`을 본다.
 * - 매니페스트가 없어도 기본 dirs로 구성요소를 읽을 수 있다(location 'none').
 * - `skills`: 문자열·문자열 배열은 기본 skills/에 **추가**된다(dirs.skills 유지).
 * - `commands`·`agents`: 문자열이면 기본 디렉터리를 **대체**한다.
 * - `hooks`·`mcpServers`: 경로 문자열·인라인 객체·배열 모두 기본 파일과
 *   **병합**된다(대체 아님).
 * - 모든 경로는 플러그인 루트 기준 상대경로다. 절대경로·루트 밖(.. 탈출)은
 *   무시하고, `.mcpb`/`.dxt` 번들은 열지 않고 formatNotes에 정보만 남긴다.
 *   필드별 파싱 규칙은 plugin-manifest-fields.ts가 담당한다.
 */
import { join } from 'node:path';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { parseJsonc } from '../../core/parsers';
import { toDisplay } from '../../core/paths';
import {
  applyManifestFields,
  DEFAULT_DIRS,
  type ManifestDirs,
  type ManifestSource,
} from './plugin-manifest-fields';

export type { ManifestSource };

const ADAPTER_ID = 'claude-code';

/** description 절단 상한(design.md 6절: 설명만 저장). */
const MAX_DESCRIPTION = 500;

/** 매니페스트 파일 정보. 인라인 소스의 근거와 줄 번호 계산에 쓴다. */
export interface ManifestFileRef {
  abs: string;
  display: string;
  /** 인라인 소스의 jsoncLineOf 계산용 원문. 출력에는 남지 않는다. */
  text: string;
}

export interface PluginManifest {
  location: '.claude-plugin' | 'root' | 'none';
  /** 매니페스트 파일의 DisplayPath. 없으면 생략. */
  path?: string;
  /** 매니페스트 파일 정보. 인라인 hooks·mcpServers 근거에 사용. */
  file?: ManifestFileRef;
  name?: string;
  description?: string;
  version?: string;
  dirs: ManifestDirs;
  /** 기본 skills/에 추가할 skills 필드 경로(절대경로, 유효한 것만). */
  extraSkills: string[];
  /** hooks 필드 소스(기본 hooks.json과 병합). */
  hooksSources: ManifestSource[];
  /** mcpServers 필드 소스(기본 .mcp.json과 병합). */
  mcpSources: ManifestSource[];
  formatNotes: string[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

interface ManifestFile {
  data: Record<string, unknown>;
  abs: string;
  display: string;
  text: string;
  location: '.claude-plugin' | 'root';
}

/** 매니페스트 파일 하나를 읽고 JSONC로 파싱한다. ENOENT는 undefined. */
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
  return { data: parsed.value, abs, display, text: res.value, location };
}

/** 빈 매니페스트(기본 dirs)를 만든다. */
function emptyManifest(location: PluginManifest['location']): PluginManifest {
  return { location, dirs: { ...DEFAULT_DIRS }, extraSkills: [], hooksSources: [], mcpSources: [], formatNotes: [] };
}

/** 플러그인 디렉터리의 매니페스트를 찾는다. installPathAbs가 없으면 기본 dirs의 'none'. */
export async function readManifest(ctx: ScanContext, installPathAbs: string | undefined, emitter?: Emitter): Promise<PluginManifest> {
  if (installPathAbs === undefined) return emptyManifest('none');
  const found =
    (await readAt(ctx, emitter, join(installPathAbs, '.claude-plugin', 'plugin.json'), '.claude-plugin')) ??
    (await readAt(ctx, emitter, join(installPathAbs, 'plugin.json'), 'root'));
  if (found === undefined) return emptyManifest('none');

  const dirs: ManifestDirs = { ...DEFAULT_DIRS };
  const notes: string[] = [];
  const extraSkills: string[] = [];
  const hooksSources: ManifestSource[] = [];
  const mcpSources: ManifestSource[] = [];
  await applyManifestFields(dirs, notes, extraSkills, hooksSources, mcpSources, installPathAbs, ctx.fs, found.data);
  const name = asString(found.data['name']);
  const version = asString(found.data['version']);
  const description = typeof found.data['description'] === 'string' ? found.data['description'].slice(0, MAX_DESCRIPTION) : undefined;
  return {
    location: found.location,
    path: found.display,
    file: { abs: found.abs, display: found.display, text: found.text },
    ...(name !== undefined ? { name } : {}),
    ...(description !== undefined ? { description } : {}),
    ...(version !== undefined ? { version } : {}),
    dirs,
    extraSkills,
    hooksSources,
    mcpSources,
    formatNotes: notes,
  };
}
