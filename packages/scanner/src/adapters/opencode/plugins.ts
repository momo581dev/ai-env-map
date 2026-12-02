/**
 * opencode 플러그인(5단계).
 *
 * 활성 규칙(소스별):
 * 1. 서버 플러그인(자동 로드): `plugins/`·`plugin/` 디렉터리의 .ts/.js 파일.
 *    본문은 읽지 않고 파일 이름만 쓴다. 활성 = 자동 로드(confirmed).
 * 2. opencode.json(c)의 `plugin` 배열(npm 이름·경로): 서버 플러그인, via 'config'.
 * 3. tui.json의 `plugin` 배열: TUI 전용(pluginKind 'tui'). `plugin_enabled` 맵
 *    값으로 활성 판정, 맵에 없으면 'unknown'(미지정).
 *
 * 이름이 `orca-opencode-status`로 시작하면 tool:opencode → orch:orca
 * `hookedBy` confirmed(evidence note 'Orca 상태 플러그인').
 */
import { join } from 'node:path';
import type { OriginBadge, PathRef, PluginNode, ScopeKind } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { orchNodeId, pluginNodeId, toolNodeId } from '../../core/ids';
import { tildify, toDisplay } from '../../core/paths';
import type { ConfigSource } from './config';
import { scanOpencodePluginDir } from './plugin-dir';
import { configPluginNames, readTuiInfo, type TuiInfo } from './plugin-sources';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

/** 서버 플러그인 자동 로드 대상 확장자. */
const AUTOLOAD_EXT = /(?:\.ts|\.js)$/;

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

/**
 * 플러그인 스캔 총괄. cfgDir은 tui.json이 있는 디렉터리(전역 `~/.config/opencode`,
 * 프로젝트 `<project>/.opencode`). cfgPlugin은 opencode.json(c)의 `plugin` 키 값.
 * 같은 이름의 소스는 하나로 합쳐 보므로 반환값은 고유 플러그인 이름 수다.
 */
export async function scanOpencodePlugins(
  ctx: ScanContext,
  emitter: Emitter,
  cfgDir: string,
  scope: ScopeKind,
  badge: OriginBadge,
  cfgPlugin?: { value: unknown; origin: ConfigSource },
): Promise<number> {
  const tui = await readTuiInfo(ctx, emitter, join(cfgDir, 'tui.json'));
  const known = new Set<string>();
  for (const dirName of ['plugins', 'plugin']) {
    await scanOpencodePluginDir(ctx, emitter, join(cfgDir, dirName), tui, scope, badge, known, AUTOLOAD_EXT);
  }
  if (cfgPlugin !== undefined) emitConfigPlugins(ctx, emitter, cfgPlugin, scope, badge, known);
  emitTuiOnlyPlugins(ctx, emitter, tui, scope, badge, known);
  return known.size;
}

/** opencode.json(c) `plugin` 배열 → 서버 플러그인 노드(via 'config', enabled true). */
function emitConfigPlugins(
  ctx: ScanContext,
  emitter: Emitter,
  cfgPlugin: { value: unknown; origin: ConfigSource },
  scope: ScopeKind,
  badge: OriginBadge,
  known: Set<string>,
): void {
  const names = configPluginNames(cfgPlugin.value);
  if (names.length === 0) return;
  const pathRef: PathRef = { path: cfgPlugin.origin.display, isSymlink: false };
  for (const name of names) {
    known.add(name);
    const node: PluginNode = {
      id: pluginNodeId(ADAPTER_ID, undefined, name),
      kind: 'plugin',
      name,
      owner: ADAPTER_ID,
      pluginKey: name,
      pluginKind: 'server',
      enabled: true,
      manifest: { location: 'none' },
      otherCachedVersions: [],
      occurrences: [
        { tool: ADAPTER_ID, scope, badge, via: 'config', path: pathRef, evidence: [{ file: cfgPlugin.origin.display, keyPath: 'plugin' }] },
      ],
      warningIds: [],
    };
    emitter.addNode(node);
    emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: node.id, confidence: 'confirmed', evidence: [{ file: cfgPlugin.origin.display, keyPath: 'plugin' }] });
  }
}

/** tui.json `plugin` 배열 중 디렉터리·config에 없는 이름 → TUI 전용 플러그인. */
function emitTuiOnlyPlugins(
  ctx: ScanContext,
  emitter: Emitter,
  tui: TuiInfo,
  scope: ScopeKind,
  badge: OriginBadge,
  known: Set<string>,
): void {
  if (tui.names === undefined) return;
  const pathRef: PathRef = { path: tui.display, isSymlink: false };
  for (const name of tui.names) {
    if (known.has(name)) continue;
    known.add(name);
    const enabled = tui.enabled?.[name];
    const node: PluginNode = {
      id: pluginNodeId(ADAPTER_ID, undefined, name),
      kind: 'plugin',
      name,
      owner: ADAPTER_ID,
      pluginKey: name,
      pluginKind: 'tui',
      enabled: typeof enabled === 'boolean' ? enabled : 'unknown',
      manifest: { location: 'none' },
      otherCachedVersions: [],
      occurrences: [
        { tool: ADAPTER_ID, scope, badge, via: 'tui', path: pathRef, evidence: [{ file: tui.display, keyPath: 'plugin' }] },
      ],
      warningIds: [],
    };
    emitter.addNode(node);
    emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: node.id, confidence: 'confirmed', evidence: [{ file: tui.display, keyPath: 'plugin' }] });
  }
}
