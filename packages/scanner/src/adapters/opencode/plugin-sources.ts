/**
 * opencode 플러그인 소스 판정용 파싱(design.md 3절, 5단계 후속).
 *
 * - `tui.json`의 `plugin` 배열(basename)과 `plugin_enabled` 맵을 읽는다.
 * - `opencode.json(c)`의 `plugin` 배열을 플러그인 이름 목록으로 뽑는다.
 *   npm 패키지명(`@scope/pkg` 포함)은 원문, 경로·file:// URL은 basename.
 */
import { basename } from 'node:path';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toDisplay } from '../../core/paths';
import { parseJsonc } from '../../core/parsers';

const ADAPTER_ID = 'opencode' as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** tui.json에서 뽑은 플러그인 정보. */
export interface TuiInfo {
  /** tui.json의 DisplayPath. */
  display: string;
  /** `plugin` 배열의 basename 목록. 파일이 없거나 키가 없으면 undefined. */
  names?: string[];
  /** `plugin_enabled` 맵(값이 boolean인 항목만). 없으면 undefined. */
  enabled?: Record<string, boolean>;
}

/**
 * tui.json을 읽고 `plugin`·`plugin_enabled` 키만 화이트리스트로 뽑는다.
 * ENOENT는 조용히(오류 아님), 읽기·파싱 실패는 ScanError(+parse-error 경고).
 */
export async function readTuiInfo(ctx: ScanContext, emitter: Emitter, tuiAbs: string): Promise<TuiInfo> {
  const display = toDisplay(tuiAbs, ctx);
  const res = await ctx.fs.readText(tuiAbs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: 'tui.json을 읽지 못했습니다' });
    }
    return { display };
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    emitter.error({
      adapter: ADAPTER_ID,
      path: display,
      code: 'PARSE',
      ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}),
      ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}),
      reason: 'tui.json을 해석하지 못했습니다',
    });
    emitter.warn({ kind: 'parse-error', severity: 'warning', message: `tui.json을 해석하지 못했습니다: ${display}`, nodeIds: [`tool:${ADAPTER_ID}`], evidence: [{ file: display }] });
    return { display };
  }
  if (!isRecord(parsed.value)) return { display };
  const info: TuiInfo = { display };
  const plugin = parsed.value['plugin'];
  if (Array.isArray(plugin)) {
    const names: string[] = [];
    for (const item of plugin) {
      if (typeof item !== 'string' || item === '') continue;
      const name = tuiEntryName(item);
      if (name !== '') names.push(name);
    }
    info.names = names;
  }
  const enabled = parsed.value['plugin_enabled'];
  if (isRecord(enabled)) {
    const map: Record<string, boolean> = {};
    for (const [key, val] of Object.entries(enabled)) {
      if (typeof val === 'boolean') map[key] = val;
    }
    info.enabled = map;
  }
  return info;
}

/**
 * tui.json plugin 배열 항목의 플러그인 이름.
 * `file://` 스킴은 걷어내고 basename으로 보고, `@scope/`로 시작하면 npm 이름 원문.
 */
export function tuiEntryName(item: string): string {
  if (item.startsWith('@')) return item;
  const stripped = item.startsWith('file://') ? item.slice('file://'.length) : item;
  return basename(stripped);
}

/**
 * opencode.json(c) `plugin` 배열의 문자열 항목을 플러그인 이름 목록으로 뽑는다.
 * `@scope/pkg`(npm)는 원문, 나머지는 경로로 보고 basename을 쓴다.
 */
export function configPluginNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || item === '') continue;
    out.push(tuiEntryName(item));
  }
  return out;
}
