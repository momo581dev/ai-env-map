/**
 * Tier 3 skill 링크 프로파일 테스트(10단계 보강).
 *
 * fixtures/tier3-linked를 tmp 홈으로 복사하고 symlink는 런타임에 만든다.
 * 실제 홈은 절대 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { createSafeFs, runScan } from '@ai-env/scanner';
import type { ScanResult, ToolNode } from '@ai-env/schema';
import { makeTier3LinkedHome } from './helpers/shared-tier3-fixture';

const STORE_ID = 'store:~/.agents/skills';

function toolOf(result: ScanResult, id: string): ToolNode | undefined {
  return result.nodes.find((n) => n.id === id) as ToolNode | undefined;
}

describe('tier3 링크 프로파일', () => {
  it('링크 전용 도구는 onlySkillsDir·all과 대상 저장소 ID를 남긴다(.DS_Store 무시)', async () => {
    const home = await makeTier3LinkedHome();
    const result = await runScan({ home, adapters: [], fs: createSafeFs() });

    expect(toolOf(result, 'tool:tier3:linka')?.tier3Profile).toEqual({
      onlySkillsDir: true,
      linkedToShared: 'all',
      sharedStoreId: STORE_ID,
    });
    expect(toolOf(result, 'tool:tier3:linkb')?.tier3Profile).toEqual({
      onlySkillsDir: true,
      linkedToShared: 'all',
      sharedStoreId: STORE_ID,
    });
    expect(toolOf(result, 'tool:tier3:linka')?.counts).toEqual({ skills: 2 });
    expect(toolOf(result, 'tool:tier3:linkb')?.counts).toEqual({ skills: 1 });
    expect(result.stats.tools).toEqual({ installed: 4, notInstalled: 0, error: 0 });
  });

  it('혼합 도구는 onlySkillsDir false·some, 빈 skills는 none이며 sharedStoreId가 없다', async () => {
    const home = await makeTier3LinkedHome();
    const result = await runScan({ home, adapters: [], fs: createSafeFs() });

    expect(toolOf(result, 'tool:tier3:mixed')?.tier3Profile).toEqual({
      onlySkillsDir: false,
      linkedToShared: 'some',
    });
    expect(toolOf(result, 'tool:tier3:bare')?.tier3Profile).toEqual({
      onlySkillsDir: true,
      linkedToShared: 'none',
    });
  });

  it("링크가 있으면('all'·'some') 도구 → 공유 저장소 linksTo 선을 store당 하나 남긴다", async () => {
    const home = await makeTier3LinkedHome();
    const result = await runScan({ home, adapters: [], fs: createSafeFs() });

    const linksTo = result.edges.filter((e) => e.kind === 'linksTo');
    expect(linksTo.map((e) => e.id)).toEqual([
      'linksTo:tool:tier3:linka->store:~/.agents/skills',
      'linksTo:tool:tier3:linkb->store:~/.agents/skills',
      'linksTo:tool:tier3:mixed->store:~/.agents/skills',
    ]);
    expect(linksTo.every((e) => e.confidence === 'confirmed')).toBe(true);
    // 'none' 도구는 선이 없고, 끊어진 symlink(ghost)는 evidence에 들지 않는다.
    expect(linksTo.some((e) => e.id === 'linksTo:tool:tier3:bare->store:~/.agents/skills')).toBe(false);
    const mixed = linksTo.find((e) => e.id === 'linksTo:tool:tier3:mixed->store:~/.agents/skills');
    expect(mixed?.evidence.map((ev) => ev.file)).toEqual(['~/.mixed/skills/alpha']);
  });

  it('대상 저장소 노드가 함께 있고, 센티널은 결과에 없다', async () => {
    const home = await makeTier3LinkedHome();
    const result = await runScan({ home, adapters: [], fs: createSafeFs() });

    const store = result.nodes.find((n) => n.id === STORE_ID);
    expect(store?.kind).toBe('shared-store');
    expect(JSON.stringify(result)).not.toContain('SECRET_SENTINEL_');
  });
});
