/**
 * Claude Code 플러그인 스캔 총괄.
 * installed_plugins.json → 스코프 선택 → 매니페스트 → PluginNode → 구성요소.
 * 활성 여부는 전역 → 프로젝트 → settings.local.json 순의 enabledPlugins로 판정하고,
 * 어디에도 없으면 'unknown'(미지정)이다.
 */
import { basename, dirname, join } from 'node:path';
import type { Evidence, OriginBadge, PathRef, PluginNode } from '@ai-env/schema';
import type { ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter } from '../../core/emitter';
import { pluginNodeId, toolNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';
import { collectAgents, collectSkills, countCommands, type PluginCompArgs } from './plugin-components';
import { collectHooks } from './plugin-hooks';
import { collectMcp } from './plugin-mcp';
import { readManifest } from './plugin-manifest';
import { readInstalled, selectForScope } from './plugin-registry';
import { emitProjectUserOverrides, readProjectEnabled } from './plugin-project';
import { readEnabled, readMarketplaces } from './plugin-settings';

const ADAPTER_ID = 'claude-code';
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

/** 설치 디렉터리의 형제 디렉터리 이름(캐시 잔존 버전). 정렬해 반환한다. */
async function otherCachedVersions(ctx: ScanContext, installPathAbs: string): Promise<string[]> {
  const res = await ctx.fs.readDir(dirname(installPathAbs));
  if (!res.ok) return [];
  const self = basename(installPathAbs);
  return res.value
    .filter((e) => e.isDirectory && e.name !== self)
    .map((e) => e.name)
    .sort();
}

/** 전역='global', 프로젝트 항목은 local이면 'project-local', 아니면 'project'. */
function badgeFor(entryScope: string, scope: ScanScope): OriginBadge {
  if (scope.kind === 'global') return 'global';
  return entryScope === 'local' ? 'project-local' : 'project';
}

/** PluginNode.installScope는 알려진 세 값만 받는다. */
function installScopeOf(entryScope: string): PluginNode['installScope'] | undefined {
  return entryScope === 'user' || entryScope === 'project' || entryScope === 'local' ? entryScope : undefined;
}

/** installPath 절대경로. 상대경로면 홈 기준으로 해석한다. */
function toInstallAbs(ctx: ScanContext, installPath: string | undefined): string | undefined {
  if (installPath === undefined) return undefined;
  return installPath.startsWith('/') ? installPath : join(ctx.home, installPath);
}

/** 플러그인 설치 디렉터리용 PathRef. 경로를 모르면 빈 path에 broken true. */
function installPathRef(ctx: ScanContext, abs: string | undefined, link: Awaited<ReturnType<ScanContext['fs']['resolveLink']>> | undefined): PathRef {
  if (abs === undefined) return { path: '', isSymlink: false, broken: true };
  return {
    path: toDisplay(abs, ctx),
    ...(link?.realPath !== undefined ? { realPath: toDisplay(link.realPath, ctx) } : {}),
    isSymlink: link?.isSymlink ?? false,
    ...(link?.isSymlink === true && link.raw !== undefined
      ? { linkTarget: link.raw.startsWith('/') ? toDisplay(link.raw, ctx) : link.raw }
      : {}),
    ...(link?.broken === true ? { broken: true } : {}),
    ...(link?.loop === true ? { loop: true } : {}),
  };
}

export async function scanPlugins(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
  const emitter = createEmitter();
  const installed = await readInstalled(ctx);
  for (const error of installed.errors) {
    emitter.error(error);
    // 파싱 실패는 노드 없이 사라지므로 UI에 보일 경고도 남긴다.
    if (error.code === 'PARSE') {
      emitter.warn({
        kind: 'parse-error',
        severity: 'warning',
        message: `플러그인 설치 목록을 해석하지 못했습니다: ${error.path ?? ''}`,
        nodeIds: [],
        evidence: [{ file: error.path ?? '' }],
      });
    }
  }
  const selected = await selectForScope(installed.entries, scope, ctx);
  // 리뷰 M3: 프로젝트 scope에서는 user 항목 재발행 대상을 미리 읽는다.
  const projectEnabled = scope.kind === 'project' ? await readProjectEnabled(ctx, scope.projectPath) : undefined;
  const hasUserOverride = projectEnabled !== undefined && installed.entries.some((e) => e.scope === 'user' && projectEnabled.has(e.key));
  if (selected.length === 0 && !hasUserOverride) return emitter.output();
  const enabled = await readEnabled(ctx, scope);
  const markets = await readMarketplaces(ctx);
  const installedAbs = join(ctx.home, '.claude', 'plugins', 'installed_plugins.json');
  const installedDisplay = toDisplay(installedAbs, ctx);

  for (const entry of selected) {
    // installScope가 id에 들어간다(리뷰 M6). 구성요소의 via는 pluginKey 그대로다.
    const installScope = installScopeOf(entry.scope);
    const nodeId = pluginNodeId(ADAPTER_ID, installScope, entry.key);
    const installPathAbs = toInstallAbs(ctx, entry.installPath);
    const link = installPathAbs !== undefined ? await ctx.fs.resolveLink(installPathAbs) : undefined;
    const manifest = await readManifest(ctx, installPathAbs, emitter);
    const otherCached = installPathAbs !== undefined ? await otherCachedVersions(ctx, installPathAbs) : [];
    const badge = badgeFor(entry.scope, scope);
    const version = entry.version ?? manifest.version;
    const note = manifest.formatNotes.length > 0 ? manifest.formatNotes.join('; ') : undefined;
    const evidence: Evidence = { file: installedDisplay, keyPath: `plugins["${entry.key}"]` };

    // 설치 디렉터리가 있을 때만 구성요소를 읽는다. 개수는 노드를 만들기 전에 계산한다.
    let commandCount: number | undefined;
    if (installPathAbs !== undefined && link !== undefined && !link.broken && !link.loop) {
      const compArgs: PluginCompArgs = { ctx, emitter, pluginNodeId: nodeId, pluginKey: entry.key, installPathAbs, manifest, scope: scope.kind, badge };
      commandCount = await countCommands(compArgs);
      await Promise.all([collectSkills(compArgs), collectAgents(compArgs), collectHooks(compArgs), collectMcp(compArgs)]);
    }
    const node: PluginNode = {
      id: nodeId,
      kind: 'plugin',
      name: manifest.name ?? entry.name,
      ...(manifest.description !== undefined ? { description: manifest.description } : {}),
      owner: ADAPTER_ID,
      pluginKey: entry.key,
      ...(entry.market !== undefined ? { marketplace: entry.market } : {}),
      ...(entry.market !== undefined && markets[entry.market] !== undefined ? { marketplaceSource: markets[entry.market] } : {}),
      ...(version !== undefined ? { version } : {}),
      ...(installScope !== undefined ? { installScope } : {}),
      enabled: enabled[entry.key] ?? 'unknown',
      installPath: installPathRef(ctx, installPathAbs, link),
      manifest: { location: manifest.location, ...(manifest.path !== undefined ? { path: manifest.path } : {}) },
      otherCachedVersions: otherCached,
      ...(commandCount !== undefined ? { commandCount } : {}),
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope: scope.kind,
          badge,
          path: { path: installedDisplay, isSymlink: false },
          evidence: [note !== undefined ? { ...evidence, note } : evidence],
        },
      ],
      warningIds: [],
    };
    emitter.addNode(node);
    emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: nodeId, confidence: 'confirmed', evidence: [evidence] });
  }

  // 프로젝트 설정이 명시한 user 항목을 같은 id로 재발행한다(리뷰 M3).
  if (projectEnabled !== undefined) {
    emitProjectUserOverrides(ctx, emitter, installed.entries.filter((e) => e.scope === 'user'), projectEnabled);
  }
  return emitter.output();
}
