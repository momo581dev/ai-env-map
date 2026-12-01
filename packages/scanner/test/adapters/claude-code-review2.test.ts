/**
 * 리뷰 H3·M3 claude-code 어댑터 테스트.
 *
 * - H3: 프로젝트 settings.local.json의 hook은 via 'local'로 id가
 *   settings.json hook과 겹치지 않는다. <p>/.mcp.json은 via 없음,
 *   ~/.claude.json projects 항목 mcpServers는 via 'claude-json'이다.
 * - H3 방어: 전역+프로젝트 스캔 노드를 한 emitter에 모두 넣으면
 *   collisions()(같은 id·다른 핵심 식별 필드)가 빈 배열이어야 한다.
 * - M3: user 플러그인이 프로젝트 settings.json의 enabledPlugins에 명시되면
 *   --project 결과에서 user id 노드가 프로젝트 값으로 덮인다.
 * 실제 홈은 읽지 않는다(fixtures를 tmp로 복사).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { HookGroupNode, McpServerNode, PluginNode } from '@ai-env/schema';
import { createEmitter, runScan } from '@ai-env/scanner';
import type { AdapterOutput, ScanContext } from '@ai-env/scanner';
import { claudeCodeAdapter } from '../../src/adapters/claude-code';
import { scanCore } from '../../src/adapters/claude-code/core';
import { makePluginCtx, makePluginHome } from './helpers/plugin-fixture';
import { createSafeFs } from '../../src/core/safe-fs';

// test/adapters/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureHome = join(repoRoot, 'fixtures', 'claude-code');
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');
const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

/** fixtures/claude-code를 tmp 홈으로 복사하고 __HOME__ 토큰을 치환한다. */
async function makeCoreHome(): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `claude-review2-${randomUUID()}-`));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');
  await cp(fixtureHome, home, { recursive: true });
  const claudeJson = join(home, '.claude.json');
  const text = await readFile(claudeJson, 'utf8');
  await writeFile(claudeJson, text.replaceAll('__HOME__', home), 'utf8');
  return home;
}

function makeCoreCtx(home: string): ScanContext {
  return { home, homeReal: realpathSync(home), fs: createSafeFs(), now: () => new Date('2026-01-01T00:00:00Z') };
}

describe('프로젝트 hook·MCP 선언 id(리뷰 H3)', () => {
  it('settings.local.json hook은 via local, .mcp.json은 via 없음, claude.json은 via claude-json', async () => {
    const home = await makeCoreHome();
    const ctx = makeCoreCtx(home);
    const out = await scanCore(ctx, { kind: 'project', projectPath: join(home, 'projects', 'demo') });
    const hooks = out.nodes.filter((n): n is HookGroupNode => n.kind === 'hook-group');
    expect(hooks.map((h) => h.id)).toEqual(['hook:claude-code:project:local:UserPromptSubmit:0']);
    expect(hooks[0]?.occurrences[0]?.badge).toBe('project-local');
    const mcpIds = out.nodes.filter((n) => n.kind === 'mcp-server').map((n) => n.id).sort();
    expect(mcpIds).toEqual([
      'mcpdecl:claude-code:project:-:other-mcp',
      'mcpdecl:claude-code:project:-:proj-mcp',
      'mcpdecl:claude-code:project:claude-json:local-only',
    ]);
  });

  it('방어: 전역+프로젝트 스캔 노드를 한 emitter에 모으면 충돌 후보가 없다', async () => {
    const home = await makeCoreHome();
    const ctx = makeCoreCtx(home);
    const globalOut = await scanCore(ctx, { kind: 'global' });
    const projectOut = await scanCore(ctx, { kind: 'project', projectPath: join(home, 'projects', 'demo') });
    const em = createEmitter();
    for (const node of [...globalOut.nodes, ...projectOut.nodes]) em.addNode(node);
    for (const edge of [...globalOut.edges, ...projectOut.edges]) em.addEdge(edge);
    expect(em.collisions()).toEqual([]);
    // hook: 전역(-)과 프로젝트 local의 id가 서로 다르다.
    const hookIds = em.output().nodes.filter((n) => n.kind === 'hook-group').map((n) => n.id);
    expect(hookIds).toContain('hook:claude-code:project:local:UserPromptSubmit:0');
    // mcp: .mcp.json 선언과 claude.json 선언이 같은 id로 합쳐지지 않았다.
    const mcp = em.output().nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(new Set(mcp.map((n) => n.id)).size).toBe(mcp.length);
  });
});

describe('프로젝트 settings의 user 플러그인 덮어쓰기(리뷰 M3)', () => {
  it('user u@m 전역 true, 프로젝트 settings.json false → enabled false·occurrence 2개', async () => {
    const home = await makePluginHome();
    await writeFile(
      join(home, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: { 'u@m': [{ scope: 'user', installPath: `${home}/.claude/plugins/cache/mkt/alpha/1.0.0`, version: '1.0.0' }] },
      }),
      'utf8',
    );
    await writeFile(join(home, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'u@m': true } }), 'utf8');
    await writeFile(join(home, 'projects', 'demo', '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'u@m': false } }), 'utf8');

    const result = await runScan({ home, project: join(home, 'projects', 'demo'), adapters: [claudeCodeAdapter] });
    const node = result.nodes.find((n): n is PluginNode => n.id === 'plugin:claude-code:user:u@m');
    expect(node).toBeDefined();
    expect(node?.enabled).toBe(false);
    const badges = (node?.occurrences ?? []).map((o) => o.badge);
    expect(badges).toContain('global');
    expect(badges).toContain('project');
    const projectOcc = node?.occurrences.find((o) => o.badge === 'project');
    expect(projectOcc?.evidence[0]?.file).toBe('~/projects/demo/.claude/settings.json');
    expect(projectOcc?.evidence[0]?.keyPath).toBe('enabledPlugins["u@m"]');
  });

  it('settings.local.json에만 명시되면 project-local 배지로 값을 정한다', async () => {
    const home = await makePluginHome();
    await writeFile(
      join(home, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({
        version: 2,
        plugins: { 'u@m': [{ scope: 'user', installPath: `${home}/.claude/plugins/cache/mkt/alpha/1.0.0`, version: '1.0.0' }] },
      }),
      'utf8',
    );
    await writeFile(join(home, 'projects', 'demo', '.claude', 'settings.local.json'), JSON.stringify({ enabledPlugins: { 'u@m': true } }), 'utf8');
    const result = await runScan({ home, project: join(home, 'projects', 'demo'), adapters: [claudeCodeAdapter] });
    const node = result.nodes.find((n): n is PluginNode => n.id === 'plugin:claude-code:user:u@m');
    expect(node?.enabled).toBe(true);
    expect((node?.occurrences ?? []).map((o) => o.badge)).toContain('project-local');
    const localOcc = node?.occurrences.find((o) => o.badge === 'project-local');
    expect(localOcc?.evidence[0]?.file).toBe('~/projects/demo/.claude/settings.local.json');
  });
});
