/**
 * Tier 3 "공유 skill 링크만 있는 도구" 묶음 계산(10단계 보강). 순수 함수다.
 *
 * - tier3Profile.onlySkillsDir === true && linkedToShared === 'all'인 Tier 3
 *   도구를 sharedStoreId별로 묶는다. 루트에 다른 항목이 있거나 링크가 일부
 *   도구에만 있는('some'·'none') 도구는 묶지 않는다.
 * - 묶음 ID는 `group:tier3-linked:<sharedStoreId>`로 결정적이다.
 *   이유: 드래그 위치를 localStorage에 저장하므로 ID가 안정적이어야 한다.
 * - 저장소 이름은 SharedStoreNode에서 찾는다. 없으면(오래된 스캔 결과)
 *   storeId를 그대로 쓴다.
 */
import type { ScanResult, ToolNode } from '@ai-env/schema';

/** 묶음 카드 ID 접두사. 뒤에 sharedStoreId(`store:...`)가 붙는다. */
export const TIER3_BUNDLE_PREFIX = 'group:tier3-linked:';

/** 묶음 안의 도구 한 줄. skills는 skill 개수, root는 표시 루트 경로다. */
export type Tier3BundleTool = { id: string; name: string; skills: number; root: string };

/** 묶음 카드 정보. 보드 카드와 상세 패널이 함께 쓴다. */
export type Tier3BundleInfo = {
  id: string;
  storeId: string;
  storeName: string;
  tools: Tier3BundleTool[];
};

function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** 이 도구가 묶음 대상이면 대상 공유 저장소 ID를, 아니면 null을 돌려준다. */
export function bundleStoreIdOf(n: ToolNode): string | null {
  const p = n.tier3Profile;
  if (n.tier !== 3 || p === undefined || !p.onlySkillsDir || p.linkedToShared !== 'all') return null;
  return p.sharedStoreId ?? null;
}

/**
 * 스캔 결과에서 묶음 목록을 모은다. storeId 사전순, 도구는 노드 ID
 * 사전순으로 정렬해 결정적 출력을 만든다.
 */
export function collectTier3Bundles(result: ScanResult): Tier3BundleInfo[] {
  const byStore = new Map<string, ToolNode[]>();
  const storeName = new Map<string, string>();
  for (const n of result.nodes) {
    if (n.kind === 'shared-store') storeName.set(n.id, n.name);
    if (n.kind !== 'tool') continue;
    const storeId = bundleStoreIdOf(n);
    if (storeId === null) continue;
    const list = byStore.get(storeId) ?? [];
    list.push(n);
    byStore.set(storeId, list);
  }
  return [...byStore.keys()].sort(compareStrings).map((storeId) => ({
    id: `${TIER3_BUNDLE_PREFIX}${storeId}`,
    storeId,
    storeName: storeName.get(storeId) ?? storeId,
    tools: (byStore.get(storeId) ?? [])
      .sort((a, b) => compareStrings(a.id, b.id))
      .map((t) => ({ id: t.id, name: t.name, skills: t.counts.skills ?? 0, root: t.roots[0] ?? '' })),
  }));
}

/** 선택된 ID가 묶음 카드면 정보를 돌려준다. 아니면 null. */
export function findTier3Bundle(result: ScanResult, id: string): Tier3BundleInfo | null {
  if (!id.startsWith(TIER3_BUNDLE_PREFIX)) return null;
  return collectTier3Bundles(result).find((b) => b.id === id) ?? null;
}
