/**
 * opencode 플러그인(5단계).
 *
 * - `~/.config/opencode/plugins/` 1단계 엔트리(파일·디렉터리)마다 PluginNode
 *   (installPath=엔트리 PathRef, manifest.location='none'). 본문은 읽지 않는다.
 * - `tui.json`(parseJsonc)의 `plugin` 배열 문자열(file:// URL 등)의 파일명이
 *   엔트리 이름과 같으면 enabled=true, evidence에 tui.json 추가.
 * - 이름이 `orca-opencode-status`로 시작하면 tool:opencode → orch:orca
 *   `hookedBy` confirmed(evidence note 'Orca 상태 플러그인').
 */
import { basename, join } from 'node:path';
import type { OriginBadge, PathRef, PluginNode, ScopeKind } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { orchNodeId, pluginNodeId, toolNodeId } from '../../core/ids';
import { tildify, toDisplay } from '../../core/paths';
import { parseJsonc } from '../../core/parsers';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** LinkInfo를 PathRef로 바꾼다(홈 치환 포함). */
function toPathRef(ctx: ScanContext, abs: string, link: { isSymlink: boolean; raw?: string; realPath?: string; broken: boolean; loop: boolean }): PathRef {
  return {
    path: toDisplay(abs, ctx),
    ...(link.realPath ? { realPath: toDisplay(link.realPath, ctx) } : {}),
    isSymlink: link.isSymlink,
    ...(link.isSymlink && link.raw !== undefined ? { linkTarget: tildify(link.raw, ctx.home, ctx.homeReal) } : {}),
    ...(link.broken ? { broken: true } : {}),
    ...(link.loop ? { loop: true } : {}),
  };
}

/** tui.json의 `plugin` 배열이 참조하는 파일명(basename) 목록. 없으면 undefined. */
async function readTuiPluginNames(ctx: ScanContext, emitter: Emitter, tuiAbs: string): Promise<string[] | undefined> {
  const display = toDisplay(tuiAbs, ctx);
  const res = await ctx.fs.readText(tuiAbs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: 'tui.json을 읽지 못했습니다' });
    }
    return undefined;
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
    emitter.warn({
      kind: 'parse-error',
      severity: 'warning',
      message: `tui.json을 해석하지 못했습니다: ${display}`,
      nodeIds: [TOOL_NODE_ID],
      evidence: [{ file: display }],
    });
    return undefined;
  }
  if (!isRecord(parsed.value) || !Array.isArray(parsed.value['plugin'])) return undefined;
  const names: string[] = [];
  for (const item of parsed.value['plugin']) {
    if (typeof item !== 'string' || item === '') continue;
    // file:// URL이면 스킴을 걷어내고 basename(파일명)을 쓴다.
    const stripped = item.startsWith('file://') ? item.slice('file://'.length) : item;
    const name = basename(stripped);
    if (name !== '') names.push(name);
  }
  return names;
}

/** plugins 디렉터리 1단계 스캔. 만든 plugin 노드 개수를 돌려준다. cfgDir은 tui.json 위치다. */
export async function scanOpencodePlugins(
  ctx: ScanContext,
  emitter: Emitter,
  cfgDir: string,
  scope: ScopeKind,
  badge: OriginBadge,
): Promise<number> {
  const dirAbs = join(cfgDir, 'plugins');
  if (!(await ctx.fs.lstat(dirAbs))) return 0;
  const dirRes = await ctx.fs.readDir(dirAbs);
  if (!dirRes.ok) {
    if (dirRes.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: toDisplay(dirAbs, ctx),
        code: toScanErrorCode(dirRes.error.code),
        reason: 'plugins 디렉터리를 읽지 못했습니다',
      });
    }
    return 0;
  }

  const tuiAbs = join(cfgDir, 'tui.json');
  const tuiNames = await readTuiPluginNames(ctx, emitter, tuiAbs);
  const tuiDisplay = toDisplay(tuiAbs, ctx);

  let count = 0;
  for (const entry of dirRes.value) {
    const pathAbs = join(dirAbs, entry.name);
    const display = toDisplay(pathAbs, ctx);
    const matched = tuiNames?.includes(entry.name) ?? false;
    const pathRef = toPathRef(ctx, pathAbs, await ctx.fs.resolveLink(pathAbs));

    const node: PluginNode = {
      id: pluginNodeId(ADAPTER_ID, undefined, entry.name),
      kind: 'plugin',
      name: entry.name,
      owner: ADAPTER_ID,
      pluginKey: entry.name,
      enabled: matched ? true : 'unknown',
      installPath: pathRef,
      manifest: { location: 'none' },
      otherCachedVersions: [],
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope,
          badge,
          path: pathRef,
          evidence: [{ file: display }, ...(matched ? [{ file: tuiDisplay, keyPath: 'plugin' }] : [])],
        },
      ],
      warningIds: [],
    };
    emitter.addNode(node);
    emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: node.id, confidence: 'confirmed', evidence: [{ file: display }] });
    if (entry.name.startsWith('orca-opencode-status')) {
      emitter.addEdge({
        kind: 'hookedBy',
        from: TOOL_NODE_ID,
        to: orchNodeId(),
        confidence: 'confirmed',
        evidence: [{ file: display, note: 'Orca 상태 플러그인' }],
      });
    }
    count += 1;
  }
  return count;
}
