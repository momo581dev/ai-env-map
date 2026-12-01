/**
 * Claude Code 플러그인 스캔 전역 시나리오(4b단계).
 *
 * - scanPlugins 직접 호출로 노드·엣지를 검증하고, runScan으로 도구 카드
 *   contains와 최종 결과(비밀 센티널·tmp 경로 없음)를 검증한다.
 * - 픽스처·ctx 생성은 helpers/plugin-fixture.ts를 쓴다. 실제 홈은 읽지 않는다.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { McpServerNode, PluginNode } from '@ai-env/schema';
import { runScan } from '@ai-env/scanner';
import type { AdapterOutput } from '../../src/context';
import { claudeCodeAdapter } from '../../src/adapters/claude-code';
import { scanPlugins } from '../../src/adapters/claude-code/plugins';
import { makePluginCtx, makePluginHome } from './helpers/plugin-fixture';

// 리뷰 M6: 플러그인 id에 installScope가 들어간다. 픽스처 항목은 모두 user다.
const PLUGIN = (key: string): string => `plugin:claude-code:user:${key}`;
const CACHE = '~/.claude/plugins/cache/mkt';

describe('scanPlugins 전역 스코프', () => {
  let home: string;
  let out: AdapterOutput;

  beforeAll(async () => {
    home = await makePluginHome();
    out = await scanPlugins(makePluginCtx(home), { kind: 'global' });
  });

  const pluginNode = (key: string): PluginNode | undefined =>
    out.nodes.find((n): n is PluginNode => n.id === PLUGIN(key));

  it('플러그인 노드 3개(alpha·beta·gamma), delta 없음', () => {
    const ids = out.nodes.filter((n) => n.kind === 'plugin').map((n) => n.id).sort();
    expect(ids).toEqual([PLUGIN('alpha@mkt'), PLUGIN('beta@mkt'), PLUGIN('gamma@mkt')].sort());
    expect(out.nodes.some((n) => n.id === PLUGIN('delta@mkt'))).toBe(false);
  });

  it('alpha: enabled·version·잔존 버전·매니페스트 위치·command 수·마켓플레이스 출처', () => {
    const alpha = pluginNode('alpha@mkt');
    expect(alpha).toBeDefined();
    expect(alpha?.enabled).toBe(true);
    expect(alpha?.version).toBe('1.0.0');
    expect(alpha?.otherCachedVersions).toEqual(['0.9.0']);
    expect(alpha?.manifest.location).toBe('.claude-plugin');
    expect(alpha?.commandCount).toBe(2);
    expect(alpha?.marketplaceSource).toEqual({ source: 'github', repo: 'example/mkt' });
    expect(alpha?.installPath?.path).toBe(`${CACHE}/alpha/1.0.0`);
  });

  it('alpha 구성요소 4종: 노드와 plugin providedBy 엣지', () => {
    const alphaId = PLUGIN('alpha@mkt');
    const expected = [
      `skill:${CACHE}/alpha/1.0.0/skills/alpha-skill`,
      'agent:claude-code:global:alpha@mkt:alpha-agent',
      'hook:claude-code:global:alpha@mkt:PreToolUse:0',
      'mcpdecl:claude-code:global:alpha@mkt:alpha-mcp',
    ];
    for (const id of expected) {
      expect(out.nodes.some((n) => n.id === id)).toBe(true);
      expect(out.edges.some((e) => e.kind === 'contains' && e.from === alphaId && e.to === id)).toBe(true);
      expect(out.edges.some((e) => e.kind === 'providedBy' && e.from === id && e.to === alphaId)).toBe(true);
    }
  });

  it('alpha hook: managedBy plugin·handlerTypes, mcp: headerKeys만', () => {
    const hook = out.nodes.find((n) => n.id === 'hook:claude-code:global:alpha@mkt:PreToolUse:0');
    expect(hook && 'managedBy' in hook ? hook.managedBy : undefined).toBe('plugin');
    expect(hook && 'handlerTypes' in hook ? hook.handlerTypes : undefined).toEqual(['command']);
    const mcp = out.nodes.find((n): n is McpServerNode => n.id === 'mcpdecl:claude-code:global:alpha@mkt:alpha-mcp');
    expect(mcp?.transport).toBe('http');
    expect(mcp?.headerKeys).toEqual(['Authorization']);
    expect(mcp?.url).toBe('https://mcp.example.invalid/mcp');
  });

  it('beta: enabled false·루트 매니페스트·my-skills 경로의 beta-skill', () => {
    const beta = pluginNode('beta@mkt');
    expect(beta?.enabled).toBe(false);
    expect(beta?.manifest.location).toBe('root');
    expect(beta?.version).toBe('2.0.0');
    expect(out.nodes.some((n) => n.id === `skill:${CACHE}/beta/2.0.0/my-skills/beta-skill`)).toBe(true);
  });

  it('gamma: enabled unknown·매니페스트 없음·gamma-skill 수집', () => {
    const gamma = pluginNode('gamma@mkt');
    expect(gamma?.enabled).toBe('unknown');
    expect(gamma?.manifest.location).toBe('none');
    expect(out.nodes.some((n) => n.id === `skill:${CACHE}/gamma/1.0.0/skills/gamma-skill`)).toBe(true);
  });
});

describe('runScan 전역 스캔', () => {
  it('tool:claude-code → alpha contains, 비밀 센티널·tmp 홈 경로 없음', async () => {
    const home = await makePluginHome();
    const result = await runScan({ home, adapters: [claudeCodeAdapter] });
    expect(
      result.edges.some(
        (e) => e.kind === 'contains' && e.from === 'tool:claude-code' && e.to === PLUGIN('alpha@mkt'),
      ),
    ).toBe(true);
    const json = JSON.stringify(result);
    expect(json).not.toContain('SECRET_SENTINEL');
    expect(json).not.toContain(home);
  });
});
