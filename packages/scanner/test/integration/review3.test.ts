/**
 * 리뷰 M2 통합: skills/가 없는 플러그인.
 *
 * installPath에 매니페스트·skills 없이 README.md만 있어도 runScan에서
 * 오류가 없어야 하고, tool:claude-code는 partial false로 남아야 한다
 * (skills 부재 ENOENT는 이제 오류가 아니다).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ToolNode } from '@ai-env/schema';
import { runScan } from '@ai-env/scanner';
import { claudeCodeAdapter } from '../../src/adapters/claude-code';

// test/integration/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');
const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

describe('skills 없는 플러그인 (리뷰 M2 통합)', () => {
  it('runScan: errors 0, tool:claude-code partial false, 플러그인 카드는 존재', async () => {
    await mkdir(tmpBase, { recursive: true });
    const tmp = await mkdtemp(join(tmpBase, `review3-${randomUUID()}-`));
    tmpRoots.push(tmp);
    const home = join(tmp, 'home');
    const installPath = join(home, '.claude', 'plugins', 'cache', 'mkt', 'plain', '1.0.0');
    await mkdir(installPath, { recursive: true });
    await writeFile(join(installPath, 'README.md'), '# plain\n', 'utf8');
    await writeFile(
      join(home, '.claude', 'plugins', 'installed_plugins.json'),
      JSON.stringify({ version: 2, plugins: { 'plain@mkt': [{ scope: 'user', installPath, version: '1.0.0' }] } }),
      'utf8',
    );

    const result = await runScan({ home, adapters: [claudeCodeAdapter] });
    expect(result.errors).toHaveLength(0);
    const tool = result.nodes.find((n): n is ToolNode => n.kind === 'tool' && n.id === 'tool:claude-code');
    expect(tool).toBeDefined();
    expect(tool?.status).toBe('installed');
    expect(tool?.partial).toBe(false);
    expect(tool?.errors).toHaveLength(0);
    const plain = result.nodes.find((n) => n.id === 'plugin:claude-code:user:plain@mkt');
    expect(plain).toBeDefined();
    expect(JSON.stringify(result)).not.toContain(home);
  });
});
