/**
 * Tier 3 묶음 카드(toFlow 묶음 옵션 + tier3Bundle) 순수 함수 테스트.
 * 입력은 테스트 안에서 만든 작은 가짜 ScanResult다. 실제 홈·fixtures를 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { edgeId, type AnyNode, type Edge, type ScanResult, type ToolNode } from '@ai-env/schema';
import { filterScanResult } from '../src/graph/filter';
import { toFlow } from '../src/graph/toFlow';
import { collectTier3Bundles, findTier3Bundle, TIER3_BUNDLE_PREFIX } from '../src/graph/tier3Bundle';

const STORE_ID = 'store:~/.agents/skills';
const BUNDLE_ID = `${TIER3_BUNDLE_PREFIX}${STORE_ID}`;

function baseNode(id: string, kind: AnyNode['kind'], name: string, extra: Record<string, unknown> = {}): AnyNode {
  return { id, kind, name, occurrences: [], warningIds: [], ...extra } as unknown as AnyNode;
}

function tier3Tool(id: string, name: string, profile: ToolNode['tier3Profile'], skills = 0): AnyNode {
  return baseNode(id, 'tool', name, {
    toolId: `tier3:${name}`, tier: 3, status: 'installed', partial: false, roots: [`~/.${name}`],
    counts: { skills }, ...(profile !== undefined ? { tier3Profile: profile } : {}), errors: [],
    occurrences: [{ tool: `tier3:${name}`, scope: 'global', badge: 'global', path: { path: `~/.${name}`, isSymlink: false }, evidence: [] }],
  });
}

function edge(kind: Edge['kind'], from: string, to: string): Edge {
  return { id: edgeId(kind, from, to), kind, from, to, confidence: 'confirmed', evidence: [] };
}

function scan(partial: Pick<ScanResult, 'nodes' | 'edges'>): ScanResult {
  return {
    schemaVersion: 1, generatedAt: '2026-01-01T00:00:00Z', scanner: { version: '0.0.0' },
    platform: 'darwin', scope: { kind: 'global' }, warnings: [], errors: [],
    stats: { tools: { installed: 0, notInstalled: 0, error: 0 }, nodes: 0, edges: 0, warnings: 0 },
    ...partial,
  };
}

const linkedPair = scan({
  nodes: [
    tier3Tool('tool:tier3:aaa', 'aaa', { onlySkillsDir: true, linkedToShared: 'all', sharedStoreId: STORE_ID }, 2),
    tier3Tool('tool:tier3:bbb', 'bbb', { onlySkillsDir: true, linkedToShared: 'all', sharedStoreId: STORE_ID }, 1),
    baseNode(STORE_ID, 'shared-store', '공유 skill 저장소'),
  ],
  edges: [edge('linksTo', 'tool:tier3:aaa', STORE_ID), edge('linksTo', 'tool:tier3:bbb', STORE_ID)],
});

describe('toFlow 묶음 카드', () => {
  it('링크 전용 도구들을 저장소별 묶음 카드로 만들고 개별 카드는 숨긴다', () => {
    const flow = toFlow(linkedPair);
    const bundle = flow.groups.find((g) => g.id === BUNDLE_ID);
    expect(bundle).toBeDefined();
    expect(bundle?.groupKind).toBe('tool');
    expect(bundle?.name).toBe('공유 skill 링크만 있는 도구 2개');
    expect(bundle?.subtitle).toBe('공유 skill 저장소');
    expect(bundle?.bundleTools).toEqual([
      { id: 'tool:tier3:aaa', name: 'aaa', skills: 2, root: '~/.aaa' },
      { id: 'tool:tier3:bbb', name: 'bbb', skills: 1, root: '~/.bbb' },
    ]);
    expect(flow.groups.some((g) => g.id === 'tool:tier3:aaa')).toBe(false);
    expect(flow.groups.some((g) => g.id === 'tool:tier3:bbb')).toBe(false);
  });

  it('묶인 도구들의 선은 묶음 카드 → 공유 저장소 한 선으로 합친다(개수 = 도구 수)', () => {
    const flow = toFlow(linkedPair);
    expect(flow.edges).toHaveLength(1);
    expect(flow.edges[0]).toMatchObject({ id: `agg:${BUNDLE_ID}->${STORE_ID}`, source: BUNDLE_ID, target: STORE_ID, count: 2, confidence: 'confirmed', dashed: false });
  });

  it('토글을 끄면 묶음 없이 개별 카드로 돌아온다', () => {
    const flow = toFlow(linkedPair, { groupTier3Links: false });
    expect(flow.groups.some((g) => g.id === BUNDLE_ID)).toBe(false);
    expect(flow.groups.map((g) => g.id)).toEqual(['tool:tier3:aaa', 'tool:tier3:bbb', STORE_ID]);
    expect(flow.edges).toHaveLength(2);
  });

  it('묶음 ID는 결정적이다(같은 입력이면 같은 값)', () => {
    const a = toFlow(linkedPair);
    const b = toFlow(linkedPair);
    expect(a.groups.map((g) => g.id)).toEqual(b.groups.map((g) => g.id));
    expect(a.groups.find((g) => g.id.startsWith(TIER3_BUNDLE_PREFIX))?.id).toBe('group:tier3-linked:store:~/.agents/skills');
  });
});

describe('toFlow 묶음 제외 대상', () => {
  it('혼합 도구(루트에 다른 항목)와 some·none 도구는 묶이지 않는다', () => {
    const result = scan({
      nodes: [
        tier3Tool('tool:tier3:mixed', 'mixed', { onlySkillsDir: false, linkedToShared: 'all', sharedStoreId: STORE_ID }, 2),
        tier3Tool('tool:tier3:some', 'some', { onlySkillsDir: true, linkedToShared: 'some' }, 1),
        tier3Tool('tool:tier3:none', 'none', { onlySkillsDir: true, linkedToShared: 'none' }, 0),
        baseNode(STORE_ID, 'shared-store', '공유 skill 저장소'),
      ],
      edges: [edge('linksTo', 'tool:tier3:mixed', STORE_ID), edge('linksTo', 'tool:tier3:some', STORE_ID)],
    });
    const flow = toFlow(result);
    expect(flow.groups.some((g) => g.id.startsWith(TIER3_BUNDLE_PREFIX))).toBe(false);
    for (const id of ['tool:tier3:mixed', 'tool:tier3:some', 'tool:tier3:none']) {
      expect(flow.groups.some((g) => g.id === id)).toBe(true);
    }
  });
});

describe('묶음 카드와 검색', () => {
  it('검색어가 묶인 도구 이름과 맞으면 묶음 카드가 결과에 남는다', () => {
    const filtered = filterScanResult(linkedPair, { query: 'aaa' });
    const flow = toFlow(filtered);
    const bundle = flow.groups.find((g) => g.id === BUNDLE_ID);
    expect(bundle?.bundleTools).toHaveLength(1);
    expect(bundle?.bundleTools?.[0]).toMatchObject({ id: 'tool:tier3:aaa', name: 'aaa', skills: 2 });
  });

  it('검색어가 묶인 도구와 맞지 않으면 묶음 카드도 사라진다', () => {
    const filtered = filterScanResult(linkedPair, { query: '없는이름' });
    const flow = toFlow(filtered);
    expect(flow.groups).toHaveLength(0);
  });
});

describe('collectTier3Bundles·findTier3Bundle', () => {
  it('묶음 목록은 저장소 이름을 찾아 채우고, 찾으면 정보를 돌려준다', () => {
    const bundles = collectTier3Bundles(linkedPair);
    expect(bundles).toHaveLength(1);
    expect(bundles[0]).toMatchObject({ id: BUNDLE_ID, storeId: STORE_ID, storeName: '공유 skill 저장소' });
    expect(findTier3Bundle(linkedPair, BUNDLE_ID)?.tools.map((t) => t.id)).toEqual(['tool:tier3:aaa', 'tool:tier3:bbb']);
  });

  it('묶음 카드가 아닌 ID는 null이다', () => {
    expect(findTier3Bundle(linkedPair, 'tool:tier3:aaa')).toBeNull();
    expect(findTier3Bundle(linkedPair, 'group:tier3-linked:store:~/없는/경로')).toBeNull();
  });
});
