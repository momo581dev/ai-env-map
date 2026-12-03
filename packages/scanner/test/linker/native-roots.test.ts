/**
 * 기본 skill 탐색 경로(readsFrom) 통합 테스트.
 *
 * fixtures/native-skills(tmp 사본)를 runScan으로 스캔해 opencode·codex →
 * `~/.agents/skills` 저장소, opencode → claude-code 카드의 readsFrom 엣지와
 * 옵션 변형(omit·symlink·끊어진 symlink), 결정성·tmp 경로 비노출을 검증한다.
 * 실제 홈은 절대 읽지 않는다.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { runScan } from '@ai-env/scanner';
import type { Edge, ScanResult, ToolNode } from '@ai-env/schema';
import { makeNativeSkillsHome } from '../helpers/native-skills-fixture';

const STORE = 'store:~/.agents/skills';
const OC_STORE = 'readsFrom:tool:opencode->store:~/.agents/skills';
const CX_STORE = 'readsFrom:tool:codex->store:~/.agents/skills';
const OC_CLAUDE = 'readsFrom:tool:opencode->tool:claude-code';

function toolOf(result: ScanResult, toolId: ToolNode['toolId']): ToolNode | undefined {
  return result.nodes.find((n): n is ToolNode => n.kind === 'tool' && n.toolId === toolId);
}

function readsFrom(result: ScanResult, id: string): Edge | undefined {
  return result.edges.find((e) => e.id === id);
}

describe('기본 skill 탐색 경로(readsFrom)', () => {
  let home: string;
  let base: ScanResult;

  beforeAll(async () => {
    home = await makeNativeSkillsHome();
    base = await runScan({ home });
  });

  it('1. 기본: opencode·codex → 저장소 readsFrom은 confirmed이고 표기가 같다', () => {
    for (const id of [OC_STORE, CX_STORE]) {
      const edge = readsFrom(base, id);
      expect(edge?.confidence).toBe('confirmed');
      expect(edge?.evidence[0]?.file).toBe('~/.agents/skills');
      expect(edge?.detail?.searchPath).toBe('~/.agents/skills');
      expect(edge?.to).toBe(STORE);
      expect(base.nodes.some((n) => n.kind === 'shared-store' && n.id === STORE)).toBe(true);
    }
  });

  it('2. 기본: opencode → tool:claude-code readsFrom은 possible이다', () => {
    expect(readsFrom(base, OC_CLAUDE)?.confidence).toBe('possible');
  });

  it('3. omit agents: store 엣지가 없고 warnings·errors는 기본과 같다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ omit: ['agents'] }) });
    expect(result.edges.some((e) => e.kind === 'readsFrom' && e.to === STORE)).toBe(false);
    expect(result.warnings.map((w) => w.kind)).toEqual(base.warnings.map((w) => w.kind));
    expect(result.errors.map((e) => [e.adapter, e.code])).toEqual(base.errors.map((e) => [e.adapter, e.code]));
  });

  it('4. omit claudeSkills: opencode→claude 엣지가 없고 store 엣지는 그대로다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ omit: ['claudeSkills'] }) });
    expect(readsFrom(result, OC_CLAUDE)).toBeUndefined();
    expect(readsFrom(result, OC_STORE)).toBeDefined();
    expect(readsFrom(result, CX_STORE)).toBeDefined();
  });

  it('5. omit codex: codex는 not-installed이고 codex에서 나가는 readsFrom이 없다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ omit: ['codex'] }) });
    expect(toolOf(result, 'codex')?.status).toBe('not-installed');
    expect(result.edges.some((e) => e.kind === 'readsFrom' && e.from === 'tool:codex')).toBe(false);
  });

  it('6. omit opencode: opencode에서 나가는 readsFrom이 없다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ omit: ['opencode'] }) });
    expect(result.edges.some((e) => e.kind === 'readsFrom' && e.from === 'tool:opencode')).toBe(false);
  });

  it('7. omit claude: opencode→claude 엣지가 없다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ omit: ['claude'] }) });
    expect(readsFrom(result, OC_CLAUDE)).toBeUndefined();
  });

  it('8. codexSymlink: linksTo와 readsFrom이 함께 있고 skill 노드·경고·counts가 정상이다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ codexSymlink: true }) });
    expect(result.edges.some((e) => e.kind === 'linksTo' && e.from === 'tool:codex' && e.to === 'skill:~/.agents/skills/shared-alpha')).toBe(true);
    expect(readsFrom(result, CX_STORE)).toBeDefined();
    expect(result.nodes.filter((n) => n.kind === 'skill')).toHaveLength(2);
    expect(result.warnings.some((w) => w.kind === 'skill-duplicate')).toBe(false);
    expect(toolOf(result, 'codex')?.counts.skills).toBe(1);
  });

  it('9. 기본: opencode·codex counts.skills에 저장소 skill이 들어가지 않는다', () => {
    expect(toolOf(base, 'opencode')?.counts.skills ?? 0).toBe(0);
    expect(toolOf(base, 'codex')?.counts.skills ?? 0).toBe(0);
  });

  it('10. agentsViaSymlink: readsFrom의 to가 realpath 기준 store id다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ agentsViaSymlink: true }) });
    const edges = result.edges.filter((e) => e.kind === 'readsFrom' && e.from === 'tool:opencode');
    expect(edges.map((e) => e.to)).toContain('store:~/dotfiles/agent-skills');
    const edge = edges.find((e) => e.to === 'store:~/dotfiles/agent-skills');
    expect(edge?.detail?.searchPath).toBe('~/.agents/skills');
    expect(result.nodes.some((n) => n.id === 'store:~/dotfiles/agent-skills')).toBe(true);
  });

  it('11. brokenAgents: store로 가는 readsFrom이 없다', async () => {
    const result = await runScan({ home: await makeNativeSkillsHome({ brokenAgents: true }) });
    expect(result.edges.some((e) => e.kind === 'readsFrom' && e.to.startsWith('store:'))).toBe(false);
  });

  it('12. 두 번 스캔해도 edge id 배열이 같고 중복이 없다', async () => {
    const again = await runScan({ home });
    const ids = again.edges.map((e) => e.id);
    expect(ids).toEqual(base.edges.map((e) => e.id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('13. 결과 JSON에 tmp 홈 절대경로가 없다', () => {
    expect(JSON.stringify(base)).not.toContain(home);
  });
});
