/**
 * Claude Code 플러그인 스캔 프로젝트·오류 시나리오(4b단계).
 *
 * - 프로젝트 스코프의 local 항목(설정 덮어쓰기·badge) 검증.
 * - installed_plugins.json 부재·파손·installPath 결손 시나리오 검증.
 * - 픽스처·ctx 생성은 helpers/plugin-fixture.ts를 쓴다. 실제 홈은 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { PluginNode } from '@ai-env/schema';
import { runScan } from '@ai-env/scanner';
import { claudeCodeAdapter } from '../../src/adapters/claude-code';
import { scanPlugins } from '../../src/adapters/claude-code/plugins';
import { makeEmptyHome, makePluginCtx, makePluginHome } from './helpers/plugin-fixture';

const BETA_ID = 'plugin:claude-code:beta@mkt';
const INSTALLED = '~/.claude/plugins/installed_plugins.json';

function asPlugin(nodes: readonly { id: string; kind: string }[], id: string): PluginNode | undefined {
  return nodes.find((n): n is PluginNode => n.kind === 'plugin' && n.id === id);
}

describe('프로젝트 스코프(demo)', () => {
  it('scanPlugins: beta만 선택되고 local 덮어쓰기로 enabled true·badge project-local', async () => {
    const home = await makePluginHome();
    const out = await scanPlugins(makePluginCtx(home), { kind: 'project', projectPath: join(home, 'projects', 'demo') });
    // user 항목(alpha·gamma)과 다른 프로젝트의 local 항목(delta)은 제외된다.
    const pluginIds = out.nodes.filter((n) => n.kind === 'plugin').map((n) => n.id);
    expect(pluginIds).toEqual([BETA_ID]);
    const beta = asPlugin(out.nodes, BETA_ID);
    expect(beta?.enabled).toBe(true);
    expect(beta?.installScope).toBe('local');
    expect(beta?.occurrences[0]?.scope).toBe('project');
    expect(beta?.occurrences[0]?.badge).toBe('project-local');
    expect(out.errors).toHaveLength(0);
  });

  it('runScan: beta occurrences에 global과 project-local 둘 다, delta 없음', async () => {
    const home = await makePluginHome();
    const result = await runScan({ home, project: join(home, 'projects', 'demo'), adapters: [claudeCodeAdapter] });
    const beta = asPlugin(result.nodes, BETA_ID);
    expect(beta).toBeDefined();
    const badges = (beta?.occurrences ?? []).map((o) => o.badge);
    expect(badges).toContain('global');
    expect(badges).toContain('project-local');
    // delta의 projectPath가 demo와 불일치하므로 어느 범위에도 안 나온다.
    expect(result.nodes.some((n) => n.id === 'plugin:claude-code:delta@mkt')).toBe(false);
  });
});

describe('installed_plugins.json 부재·파손', () => {
  it('파일이 없으면 출력 노드 0·오류 0', async () => {
    const out = await scanPlugins(makePluginCtx(await makeEmptyHome()), { kind: 'global' });
    expect(out.nodes).toHaveLength(0);
    expect(out.errors).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
  });

  it('파일이 깨지면 PARSE 오류(adapter claude-code)와 parse-error 경고', async () => {
    const home = await makePluginHome();
    await writeFile(join(home, '.claude', 'plugins', 'installed_plugins.json'), '{{{', 'utf8');
    const out = await scanPlugins(makePluginCtx(home), { kind: 'global' });
    expect(out.errors).toHaveLength(1);
    const err = out.errors[0];
    expect(err?.adapter).toBe('claude-code');
    expect(err?.code).toBe('PARSE');
    expect(err?.path).toBe(INSTALLED);
    expect(
      out.warnings.some((w) => w.kind === 'parse-error' && w.evidence.some((e) => e.file === INSTALLED)),
    ).toBe(true);
  });
});

describe('installPath 결손', () => {
  it('installPath가 없는 user 항목은 오류 없이 installPath.broken true', async () => {
    const home = await makePluginHome();
    // 별도 tmp 홈에서 항목만 교체한다(커밋 픽스처는 건드리지 않는다).
    const installed = join(home, '.claude', 'plugins', 'installed_plugins.json');
    await writeFile(installed, JSON.stringify({ version: 2, plugins: { 'nopath@mkt': [{ scope: 'user' }] } }), 'utf8');
    const out = await scanPlugins(makePluginCtx(home), { kind: 'global' });
    expect(out.errors).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
    const node = asPlugin(out.nodes, 'plugin:claude-code:nopath@mkt');
    expect(node).toBeDefined();
    expect(node?.installPath).toEqual({ path: '', isSymlink: false, broken: true });
    expect(node?.enabled).toBe('unknown');
  });
});
