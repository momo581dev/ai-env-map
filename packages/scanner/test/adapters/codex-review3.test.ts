/**
 * Codex 리뷰 묶음.
 *
 * - 플러그인 활성 버전은 캐시 디렉터리 semver 비교(1.10.0 > 1.9.0,
 *   프리릴리스 < 릴리스)고 otherCachedVersions는 semver 오름차순이다.
 * - agents symlink toml: 대상이 파일이면 수집, 깨진 링크는 broken-symlink
 *   경고, 대상이 디렉터리면 노드·오류 없이 건너뛴다.
 * - .system 재스캔의 오류(EACCES)도 어댑터 출력에 합쳐진다.
 */
import { describe, expect, it } from 'vitest';
import { appendFile, chmod, mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PluginNode, SubagentNode } from '@ai-env/schema';
import { codexAdapter } from '../../src/adapters/codex';
import { scanCodexSkills } from '../../src/adapters/codex/extras';
import { createEmitter } from '../../src/core/emitter';
import { makeCodexCtx, makeCodexHome } from './helpers/codex-fixture';

const globalScan = (home: string) => codexAdapter.scan(makeCodexCtx(home), { kind: 'global' });
const plugin = (nodes: readonly { kind: string; id?: string }[], id: string): PluginNode | undefined =>
  nodes.find((n): n is PluginNode => n.kind === 'plugin' && n.id === id);

describe('codex 플러그인 활성 버전 semver (리뷰)', () => {
  it('1.10.0 > 1.9.0: 활성 1.10.0, other는 semver 오름차순', async () => {
    const home = await makeCodexHome();
    const cache = join(home, '.codex', 'plugins', 'cache', 'mk');
    await mkdir(join(cache, 'sem', '1.9.0'), { recursive: true });
    await mkdir(join(cache, 'sem', '1.10.0', '.codex-plugin'), { recursive: true });
    await writeFile(join(cache, 'sem', '1.10.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ description: 'semver 테스트 플러그인', version: '1.10.0' }), 'utf8');
    await appendFile(join(home, '.codex', 'config.toml'), '\n[plugins."sem@mk"]\nenabled = true\n', 'utf8');

    const out = await globalScan(home);
    const sem = plugin(out.nodes, 'plugin:codex:-:sem@mk');
    expect(sem).toBeDefined();
    expect(sem?.version).toBe('1.10.0');
    expect(sem?.otherCachedVersions).toEqual(['1.9.0']);
    expect(sem?.manifest.path).toBe('~/.codex/plugins/cache/mk/sem/1.10.0/.codex-plugin/plugin.json');
  });

  it('프리릴리스는 릴리스보다 낮다: 활성 1.0.0, other는 1.0.0-beta', async () => {
    const home = await makeCodexHome();
    const cache = join(home, '.codex', 'plugins', 'cache', 'mk');
    await mkdir(join(cache, 'pre', '1.0.0-beta'), { recursive: true });
    await mkdir(join(cache, 'pre', '1.0.0', '.codex-plugin'), { recursive: true });
    await writeFile(join(cache, 'pre', '1.0.0', '.codex-plugin', 'plugin.json'), JSON.stringify({ description: 'prerelease 테스트', version: '1.0.0' }), 'utf8');
    await appendFile(join(home, '.codex', 'config.toml'), '\n[plugins."pre@mk"]\nenabled = true\n', 'utf8');

    const out = await globalScan(home);
    const pre = plugin(out.nodes, 'plugin:codex:-:pre@mk');
    expect(pre?.version).toBe('1.0.0');
    expect(pre?.otherCachedVersions).toEqual(['1.0.0-beta']);
    expect(pre?.manifest.path).toBe('~/.codex/plugins/cache/mk/pre/1.0.0/.codex-plugin/plugin.json');
  });
});

describe('codex agents symlink toml (리뷰)', () => {
  it('symlink toml(대상 파일)도 서브에이전트로 수집하고 실체 경로를 남긴다', async () => {
    const home = await makeCodexHome();
    const agentsDir = join(home, '.codex', 'agents');
    await symlink(join(agentsDir, '01-core', 'api-designer.toml'), join(agentsDir, 'linked.toml'));
    const out = await globalScan(home);
    // 같은 에이전트(api-designer)의 두 경유지는 같은 노드 ID로 병합된다.
    const agents = out.nodes.filter((n): n is SubagentNode => n.kind === 'subagent');
    expect(agents).toHaveLength(3);
    const linked = agents.find((a) => a.name === 'api-designer');
    expect(linked).toBeDefined();
    expect(linked?.occurrences).toHaveLength(2);
    const occ = linked?.occurrences.find((o) => o.path.isSymlink);
    expect(occ?.path.path).toBe('~/.codex/agents/linked.toml');
    expect(occ?.path.realPath).toBe('~/.codex/agents/01-core/api-designer.toml');
    expect(occ?.path.linkTarget).toBeDefined();
  });

  it('깨진 symlink는 broken-symlink 경고만 내고 오류·노드는 없다', async () => {
    const home = await makeCodexHome();
    await symlink('no-such-target', join(home, '.codex', 'agents', 'broken.toml'));
    const out = await globalScan(home);
    expect(out.nodes.filter((n): n is SubagentNode => n.kind === 'subagent')).toHaveLength(3);
    const warn = out.warnings.find((w) => w.kind === 'broken-symlink');
    expect(warn?.evidence[0]?.file).toBe('~/.codex/agents/broken.toml');
    expect(warn?.severity).toBe('warning');
    expect(out.errors).toHaveLength(0);
  });

  it('대상이 디렉터리인 symlink toml은 조용히 건너뛴다', async () => {
    const home = await makeCodexHome();
    const agentsDir = join(home, '.codex', 'agents');
    await symlink(join(agentsDir, '01-core'), join(agentsDir, 'dirlink.toml'));
    const out = await globalScan(home);
    expect(out.nodes.filter((n): n is SubagentNode => n.kind === 'subagent')).toHaveLength(3);
    expect(out.warnings.filter((w) => w.kind === 'broken-symlink')).toHaveLength(0);
    expect(out.errors).toHaveLength(0);
  });
});

describe('codex .system 재스캔 오류 흡수 (리뷰)', () => {
  it('.system EACCES 오류가 어댑터 출력에 합쳐진다', async () => {
    const home = await makeCodexHome();
    const skillsDir = join(home, '.codex', 'skills');
    const sysDir = join(skillsDir, '.system');
    await chmod(sysDir, 0o000);
    try {
      const emitter = createEmitter();
      const count = await scanCodexSkills(makeCodexCtx(home), emitter, skillsDir, 'global', 'global');
      // .system을 못 읽었으므로 skills는 루트의 cmux 1개뿐이다.
      expect(count).toBe(1);
      const out = emitter.output();
      expect(out.errors).toHaveLength(1);
      expect(out.errors[0]?.path).toBe('~/.codex/skills/.system');
      expect(out.errors[0]?.code).toBe('EACCES');
    } finally {
      await chmod(sysDir, 0o755);
    }
  });
});
