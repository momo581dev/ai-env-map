/**
 * opencode 서버 플러그인 디렉터리 1단계 스캔(5단계).
 *
 * - 엔트리(파일·디렉터리)마다 PluginNode(installPath=엔트리 PathRef,
 *   manifest.location='none'). 본문은 읽지 않는다.
 * - .ts/.js 정규 파일은 서버 자동 로드 대상이라 enabled=true(confirmed).
 *   디렉터리 등 나머지 엔트리는 자동 로드 근거가 없어 'unknown'(미지정)이다.
 * - tui.json의 `plugin` 배열에 같은 이름이 있으면 evidence에 tui.json을
 *   추가한다(활성 판정에는 영향을 주지 않는다).
 */
import { join } from 'node:path';
import type { OriginBadge, PathRef, PluginNode, ScopeKind } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { orchNodeId, pluginNodeId, toolNodeId } from '../../core/ids';
import { tildify, toDisplay } from '../../core/paths';
import type { TuiInfo } from './plugin-sources';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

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
 * 서버 플러그인 디렉터리 하나를 스캔한다. 만든 plugin 노드 개수를 돌려주고,
 * 발견한 엔트리 이름을 known에 채운다(tui.json 중복 제거용).
 */
export async function scanOpencodePluginDir(
  ctx: ScanContext,
  emitter: Emitter,
  dirAbs: string,
  tui: TuiInfo,
  scope: ScopeKind,
  badge: OriginBadge,
  known: Set<string>,
  autoloadExt: RegExp,
): Promise<number> {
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

  let count = 0;
  for (const entry of dirRes.value) {
    known.add(entry.name);
    const pathAbs = join(dirAbs, entry.name);
    const display = toDisplay(pathAbs, ctx);
    const autoLoaded = entry.isFile && autoloadExt.test(entry.name);
    const matched = tui.names?.includes(entry.name) ?? false;
    const pathRef = toPathRef(ctx, pathAbs, await ctx.fs.resolveLink(pathAbs));

    const node: PluginNode = {
      id: pluginNodeId(ADAPTER_ID, undefined, entry.name),
      kind: 'plugin',
      name: entry.name,
      owner: ADAPTER_ID,
      pluginKey: entry.name,
      pluginKind: 'server',
      enabled: autoLoaded ? true : 'unknown',
      installPath: pathRef,
      manifest: { location: 'none' },
      otherCachedVersions: [],
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope,
          badge,
          path: pathRef,
          evidence: [{ file: display }, ...(matched ? [{ file: tui.display, keyPath: 'plugin' }] : [])],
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
