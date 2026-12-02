/**
 * Tier 3 동적 어댑터(7b단계, design.md 3절 "Tier 3").
 *
 * - 홈 1단계 dot 디렉터리(심볼릭 링크 제외) 중 `<dir>/skills/`가 디렉터인
 *   것을 찾아 Adapter[]를 만든다(DynamicAdapter 계약).
 * - 제외 루트: Tier 1·2 도구 설정, 공유 저장소, 시스템 디렉터리.
 * - 각 어댑터는 ToolNode 하나(계산: skills 개수)만 내놓는다. 개별 skill
 *   노드는 만들지 않고, `skills/` 안의 SKILL.md 외 파일은 열지 않는다
 *   (countSkills는 readDir·lstat만 쓴다).
 * - tier3Profile(링크 프로파일)을 남기고, 공유 저장소로 링크된 항목이
 *   있으면 도구 → 공유 저장소 linksTo 엣지(store당 하나, confirmed)를
 *   만든다. 개수는 viewer가 기존 선 합치기 라벨로 센다.
 * - id·이름은 앞 점(`.`)을 제거한 디렉터리 이름이다. id 사전순 정렬.
 */
import { join } from 'node:path';
import { edgeId, type ToolId, type ToolNode } from '@ai-env/schema';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { toolNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';
import { countSkills } from '../tier2/common';
import { inspectTier3Profile } from './profile';

export interface DynamicAdapter {
  id: 'tier3';
  detectAll(ctx: ScanContext): Promise<Adapter[]>;
}

/**
 * 탐색에서 제외하는 홈 1단계 dot 디렉터리.
 * Tier 1·2 도구 루트와 공유 저장소(`.agents`, `.ai`)를 포함한다.
 */
const EXCLUDED_ROOTS: ReadonlySet<string> = new Set([
  '.claude',
  '.claude-personal',
  '.codex',
  '.config',
  '.agents',
  '.cursor',
  '.gemini',
  '.ai',
  '.orca',
  '.opencode',
  '.git',
  '.npm',
  '.cache',
  '.Trash',
  '.local',
]);

/** 감지된 디렉터리 하나를 Tier 3 Adapter로 만든다. */
function makeTier3Adapter(dirAbs: string, dirName: string): Adapter {
  const name = dirName.slice(1); // 앞 점 제거
  const id = `tier3:${name}` as ToolId;
  const skillsAbs = join(dirAbs, 'skills');
  return {
    id,
    tier: 3,
    displayName: name,
    supportsProjectScope: false,
    async detect(): Promise<DetectResult> {
      return { installed: true, roots: [dirAbs] };
    },
    async scan(ctx: ScanContext, _scope: ScanScope): Promise<AdapterOutput> {
      const count = await countSkills(ctx, skillsAbs);
      const inspection = await inspectTier3Profile(ctx, dirAbs, skillsAbs);
      const rootDisplay = toDisplay(dirAbs, ctx);
      const toolNode: ToolNode = {
        id: toolNodeId(id),
        kind: 'tool',
        name,
        toolId: id,
        tier: 3,
        status: 'installed',
        partial: false,
        roots: [rootDisplay],
        counts: { skills: count },
        tier3Profile: inspection.profile,
        errors: [],
        occurrences: [
          {
            tool: id,
            scope: 'global',
            badge: 'global',
            path: { path: rootDisplay, isSymlink: false },
            evidence: [{ file: rootDisplay }],
          },
        ],
        warningIds: [],
      };
      // 도구 → 공유 저장소 linksTo(store당 하나). 같은 id 엣지는 emitter가
      // 이미 병합하므로 여기서 중복 생성하지 않게 store별로 한 번만 만든다.
      const edges = [...inspection.linkedStores.entries()]
        .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
        .map(([storeId, files]) => ({
          id: edgeId('linksTo', toolNode.id, storeId),
          kind: 'linksTo' as const,
          from: toolNode.id,
          to: storeId,
          confidence: 'confirmed' as const,
          evidence: files.map((file) => ({ file })),
        }));
      return { nodes: [toolNode], edges, warnings: [], errors: [] };
    },
  };
}

/** 홈 1단계 dot 디렉터리를 탐색해 Adapter[]를 만든다(id 사전순). */
export const tier3Adapter: DynamicAdapter = {
  id: 'tier3',
  async detectAll(ctx: ScanContext): Promise<Adapter[]> {
    const res = await ctx.fs.readDir(ctx.home);
    if (!res.ok) throw new Error('tier3: home readDir failed');
    const found: Adapter[] = [];
    for (const entry of res.value) {
      if (!entry.name.startsWith('.')) continue;
      if (entry.isSymlink || !entry.isDirectory) continue;
      if (EXCLUDED_ROOTS.has(entry.name)) continue;
      const dirAbs = join(ctx.home, entry.name);
      const skillsStat = await ctx.fs.lstat(join(dirAbs, 'skills'));
      if (!skillsStat || !skillsStat.isDirectory) continue;
      found.push(makeTier3Adapter(dirAbs, entry.name));
    }
    found.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return found;
  },
};
