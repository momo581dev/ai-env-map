/**
 * 프로젝트 settings의 user 플러그인 활성 덮어쓰기(리뷰 M3).
 *
 * - 프로젝트 scope 스캔에서, user 항목(전역에서 수집되는 것) 중
 *   `<p>/.claude/settings.json` 또는 `<p>/.claude/settings.local.json`의
 *   `enabledPlugins`에 **명시된** 키만 골라 user 노드와 같은 id로
 *   PluginNode를 다시 내놓는다. enabled는 프로젝트 쪽 병합 값(boolean)이다.
 * - occurrence는 1개고 배지는 마지막으로 값을 정한 파일 기준
 *   ('project' 또는 'project-local')이며, evidence 파일도 그 설정 파일이다.
 * - 나머지 필드는 최소로 둔다. 링커 병합(id 동일)과 emitter의 선택 필드
 *   채우기(M4), overlay가 enabled만 덮는 판정이 최종 값을 만든다.
 */
import { join } from 'node:path';
import type { Evidence, PluginNode } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { pluginNodeId } from '../../core/ids';
import { parseJsonc } from '../../core/parsers';
import { toDisplay } from '../../core/paths';
import type { InstalledEntry } from './plugin-registry';

const ADAPTER_ID = 'claude-code';

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 프로젝트 설정이 마지막으로 정한 enabledPlugins 값과 그 근거 파일. */
interface ProjectEnabledInfo {
  value: boolean;
  fileAbs: string;
  badge: 'project' | 'project-local';
}

/**
 * 프로젝트 settings.json → settings.local.json 순으로 enabledPlugins를
 * 병합한다. 같은 키는 나중 파일이 이기므로 값·배지·근거 파일도 나중 값이다.
 * 읽기·파싱 실패는 건너뛴다(오류 보고는 코어 스캔이 담당한다).
 */
export async function readProjectEnabled(
  ctx: ScanContext,
  projectPath: string,
): Promise<Map<string, ProjectEnabledInfo>> {
  const files = [
    { abs: join(projectPath, '.claude', 'settings.json'), badge: 'project' as const },
    { abs: join(projectPath, '.claude', 'settings.local.json'), badge: 'project-local' as const },
  ];
  const out = new Map<string, ProjectEnabledInfo>();
  for (const f of files) {
    const res = await ctx.fs.readText(f.abs);
    if (!res.ok) continue;
    const parsed = parseJsonc(res.value);
    if (!parsed.ok || !isRecord(parsed.value)) continue;
    const enabled = parsed.value['enabledPlugins'];
    if (!isRecord(enabled)) continue;
    for (const [key, val] of Object.entries(enabled)) {
      if (typeof val !== 'boolean') continue;
      out.set(key, { value: val, fileAbs: f.abs, badge: f.badge });
    }
  }
  return out;
}

/**
 * user 항목 중 프로젝트 설정에 명시된 키를 같은 id(`plugin:<tool>:user:<key>`)
 * 로 재발행한다. 최소 필드만 채운 노드를 돌려준 값만큼 만든다.
 */
export function emitProjectUserOverrides(
  ctx: ScanContext,
  emitter: Emitter,
  userEntries: InstalledEntry[],
  projectEnabled: Map<string, ProjectEnabledInfo>,
): number {
  let count = 0;
  for (const entry of userEntries) {
    const info = projectEnabled.get(entry.key);
    if (info === undefined) continue;
    const display = toDisplay(info.fileAbs, ctx);
    const evidence: Evidence = { file: display, keyPath: `enabledPlugins["${entry.key}"]` };
    const node: PluginNode = {
      id: pluginNodeId(ADAPTER_ID, 'user', entry.key),
      kind: 'plugin',
      name: entry.name,
      owner: ADAPTER_ID,
      pluginKey: entry.key,
      enabled: info.value,
      manifest: { location: 'none' },
      otherCachedVersions: [],
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope: 'project',
          badge: info.badge,
          path: { path: display, isSymlink: false },
          evidence: [evidence],
        },
      ],
      warningIds: [],
    };
    emitter.addNode(node);
    count += 1;
  }
  return count;
}
