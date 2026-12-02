/**
 * 플러그인 매니페스트 필드별 규칙 파싱(3b 단계). plugin-manifest.ts에서
 * 분리한 것 — 150줄 이하 유지용.
 *
 * - `skills`: 문자열·문자열 배열 → 기본 skills/에 추가(extraSkills, 절대경로).
 * - `commands`·`agents`: 문자열 → 기본 디렉터리 대체.
 * - `hooks`·`mcpServers`: 경로 문자열·인라인 객체·배열 → 병합 소스.
 * - 절대경로·루트 밖(.. 탈출)·루트 밖으로 가리키는 symlink는 무시하고 note를
 *   남긴다(리뷰 8). `.mcpb`/`.dxt` 번들은 열지 않고 "읽을 수 없는 번들"
 *   note만 남긴다.
 */
import type { SafeFs } from '../../core/safe-fs';
import { isBundlePath, resolveInPluginRoot } from './plugin-paths';

/** 매니페스트가 정하는 구성요소 상대경로(기본값). */
export interface ManifestDirs {
  skills: string;
  agents: string;
  commands: string;
  hooks: string;
  mcp: string;
}

/** 매니페스트 위치별 기본 상대경로. */
export const DEFAULT_DIRS: ManifestDirs = {
  skills: 'skills',
  agents: 'agents',
  commands: 'commands',
  hooks: 'hooks/hooks.json',
  mcp: '.mcp.json',
};

/**
 * hooks·mcpServers 필드의 소스 하나. 경로 파일 또는 인라인 객체다.
 * 인라인의 근거(파일·줄)는 매니페스트 파일 자체다.
 */
export type ManifestSource = { kind: 'file'; abs: string } | { kind: 'inline'; value: Record<string, unknown> };

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 유효한 상대경로인지 검사하고, 무시 사유를 formatNotes에 남긴다. */
async function checkPath(rootAbs: string, fs: SafeFs, notes: string[], label: string, rel: string): Promise<boolean> {
  if (isBundlePath(rel)) {
    notes.push(`읽을 수 없는 번들: ${rel}`);
    return false;
  }
  if ((await resolveInPluginRoot(rootAbs, rel, fs)) === undefined) {
    notes.push(`매니페스트 경로 무시(루트 밖): ${label}`);
    return false;
  }
  return true;
}

/** skills(문자열·문자열 배열이면 기본 skills/에 추가, 절대경로로 수집). */
export async function collectExtraSkills(extra: string[], rootAbs: string, fs: SafeFs, notes: string[], v: unknown): Promise<void> {
  const items = typeof v === 'string' ? [v] : Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : undefined;
  if (items === undefined) {
    if (v !== undefined) notes.push('매니페스트 필드 형식 확인 필요: skills');
    return;
  }
  for (const rel of items) {
    if (isBundlePath(rel)) {
      notes.push(`읽을 수 없는 번들: ${rel}`);
      continue;
    }
    const abs = await resolveInPluginRoot(rootAbs, rel, fs);
    if (abs === undefined) {
      notes.push('매니페스트 경로 무시(루트 밖): skills');
      continue;
    }
    extra.push(abs);
  }
}

/** hooks·mcpServers 소스(경로 문자열·인라인 객체·배열) 수집. */
export async function collectSources(out: ManifestSource[], rootAbs: string, fs: SafeFs, notes: string[], label: string, v: unknown): Promise<void> {
  if (typeof v === 'string' && v !== '') {
    if (isBundlePath(v)) {
      notes.push(`읽을 수 없는 번들: ${v}`);
      return;
    }
    const abs = await resolveInPluginRoot(rootAbs, v, fs);
    if (abs === undefined) {
      notes.push(`매니페스트 경로 무시(루트 밖): ${label}`);
      return;
    }
    out.push({ kind: 'file', abs });
    return;
  }
  if (isRecord(v)) {
    out.push({ kind: 'inline', value: v });
    return;
  }
  if (Array.isArray(v)) {
    for (const item of v) await collectSources(out, rootAbs, fs, notes, label, item);
    return;
  }
  if (v !== undefined) notes.push(`매니페스트 필드 형식 확인 필요: ${label}`);
}

/** commands·agents(문자열이면 기본 디렉터리 대체, 그 외는 note). */
async function applyReplDir(dirs: ManifestDirs, rootAbs: string, fs: SafeFs, notes: string[], field: 'agents' | 'commands', jsonKey: string, v: unknown): Promise<void> {
  if (typeof v === 'string' && v !== '') {
    if (await checkPath(rootAbs, fs, notes, jsonKey, v)) dirs[field] = v;
    return;
  }
  if (v !== undefined) notes.push(`매니페스트 필드 형식 확인 필요: ${jsonKey}`);
}

/**
 * 매니페스트 필드(skills·agents·commands·hooks·mcpServers)를 규칙별로
 * dirs·extraSkills·소스·formatNotes에 반영한다.
 */
export async function applyManifestFields(
  dirs: ManifestDirs,
  notes: string[],
  extraSkills: string[],
  hooksSources: ManifestSource[],
  mcpSources: ManifestSource[],
  rootAbs: string,
  fs: SafeFs,
  data: Record<string, unknown>,
): Promise<void> {
  await collectExtraSkills(extraSkills, rootAbs, fs, notes, data['skills']);
  await applyReplDir(dirs, rootAbs, fs, notes, 'agents', 'agents', data['agents']);
  await applyReplDir(dirs, rootAbs, fs, notes, 'commands', 'commands', data['commands']);
  await collectSources(hooksSources, rootAbs, fs, notes, 'hooks', data['hooks']);
  await collectSources(mcpSources, rootAbs, fs, notes, 'mcpServers', data['mcpServers']);
}
