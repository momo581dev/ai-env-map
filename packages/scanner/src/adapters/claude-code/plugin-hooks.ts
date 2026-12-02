/**
 * 플러그인 hook 수집(3b 단계) — 기본 hooks.json + 매니페스트 `hooks` 소스 병합.
 *
 * - 소스 순서: 기본 hooks/hooks.json → 매니페스트 소스(경로 문자열·인라인 객체,
 *   배열은 평탄화). 같은 이벤트는 소스를 이어받아 0부터 연속으로 번호를 매긴다.
 * - 인라인 객체는 이벤트 맵 그 자체이고, 근거 파일은 매니페스트다.
 * - hook은 이벤트·matcher·핸들러 type만 저장한다. command 필드는 읽지도
 *   저장하지도 않는다(design.md 5절: hook 명령 원문 비저장).
 */
import { join } from 'node:path';
import type { Emitter } from '../../core/emitter';
import { hookNodeId } from '../../core/ids';
import { jsoncLineOf } from '../../core/parsers';
import { toDisplay } from '../../core/paths';
import { readJsoncFile } from './plugin-files';
import { isRecord, linkPair, type PluginCompArgs } from './plugin-components';
import type { ManifestSource, ManifestFileRef } from './plugin-manifest';

const ADAPTER_ID = 'claude-code';

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return isRecord(v) ? v : undefined;
}

/** 파일 내용 또는 인라인 객체에서 이벤트 맵을 뽑는다. `hooks` 래퍼 우선. */
function eventMapOf(value: unknown): { map: Record<string, unknown>; prefix: string } | undefined {
  const rec = asRecord(value);
  if (rec === undefined) return undefined;
  const hooks = asRecord(rec['hooks']);
  return hooks !== undefined ? { map: hooks, prefix: 'hooks' } : { map: rec, prefix: '' };
}

interface HookSource {
  event: string;
  groups: unknown[];
  fileDisplay: string;
  text: string | undefined;
  keyPrefix: string;
}

/** 이벤트 맵 하나를 소스 목록으로 편집한다. */
function pushEventMap(out: HookSource[], value: unknown, fileDisplay: string, text: string | undefined): void {
  const parsed = eventMapOf(value);
  if (parsed === undefined) return;
  for (const [event, groups] of Object.entries(parsed.map)) {
    if (!Array.isArray(groups)) continue;
    out.push({ event, groups, fileDisplay, text, keyPrefix: parsed.prefix });
  }
}

/** 매니페스트 소스(경로·인라인)를 HookSource로 펼친다. */
async function resolveManifestSources(a: PluginCompArgs, sources: ManifestSource[], out: HookSource[]): Promise<void> {
  for (const src of sources) {
    if (src.kind === 'file') {
      const file = await readJsoncFile(a.ctx, a.emitter, a.pluginNodeId, src.abs);
      if (file !== undefined) pushEventMap(out, file.value, toDisplay(src.abs, a.ctx), file.text);
      continue;
    }
    const mf: ManifestFileRef | undefined = a.manifest.file;
    if (mf !== undefined) pushEventMap(out, src.value, mf.display, mf.text);
  }
}

/** HookSource 하나의 그룹을 HookGroupNode로 만든다. 이벤트별 인덱스는 next가 관리. */
function emitGroups(a: PluginCompArgs, src: HookSource, next: Map<string, number>): void {
  const contextPrefix = src.keyPrefix === '' ? [] : [src.keyPrefix];
  let groupInSource = 0;
  for (const groupValue of src.groups) {
    const group = asRecord(groupValue);
    if (group === undefined) continue;
    const event = src.event;
    const line = src.text !== undefined ? jsoncLineOf(src.text, [...contextPrefix, event, groupInSource]) : undefined;
    groupInSource += 1;
    const index = next.get(event) ?? 0;
    next.set(event, index + 1);
    const matcher = typeof group['matcher'] === 'string' ? group['matcher'] : undefined;
    // 명령 원문(command)은 여기서 읽지 않는다. type만 수집한다.
    const handlers = Array.isArray(group['hooks']) ? group['hooks'].filter(isRecord) : [];
    const handlerTypes = [...new Set(handlers.map((h) => (typeof h['type'] === 'string' ? h['type'] : undefined)).filter((t): t is string => t !== undefined))].sort();
    const nodeId = hookNodeId(ADAPTER_ID, a.scope, a.pluginKey, event, index);
    a.emitter.addNode({
      id: nodeId,
      kind: 'hook-group',
      name: matcher !== undefined ? `${event} · ${matcher}` : event,
      owner: ADAPTER_ID,
      event,
      ...(matcher !== undefined ? { matcher } : {}),
      managedBy: 'plugin',
      handlerCount: handlers.length,
      handlerTypes,
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope: a.scope,
          badge: a.badge,
          via: a.pluginKey,
          path: { path: src.fileDisplay, isSymlink: false },
          evidence: [{ file: src.fileDisplay, keyPath: `${src.keyPrefix === '' ? '' : `${src.keyPrefix}.`}${event}[${index}]`, ...(line !== undefined ? { line } : {}) }],
        },
      ],
      warningIds: [],
    });
    linkPair(a, nodeId, src.fileDisplay);
  }
}

/**
 * 플러그인 hook 수집: 기본 hooks.json + 매니페스트 `hooks` 소스(경로·인라인·배열).
 * 같은 이벤트의 그룹 인덱스는 소스 사이에서 이어진다.
 */
export async function collectHooks(a: PluginCompArgs): Promise<void> {
  const next = new Map<string, number>();
  const sources: HookSource[] = [];
  const defaultFile = await readJsoncFile(a.ctx, a.emitter, a.pluginNodeId, join(a.installPathAbs, a.manifest.dirs.hooks));
  if (defaultFile !== undefined) pushEventMap(sources, defaultFile.value, toDisplay(join(a.installPathAbs, a.manifest.dirs.hooks), a.ctx), defaultFile.text);
  await resolveManifestSources(a, a.manifest.hooksSources, sources);
  for (const src of sources) emitGroups(a, src, next);
}
