/**
 * 플러그인 루트 밖을 가리키는 symlink 무시 테스트(리뷰 8).
 *
 * - 매니페스트 skills 경로가 루트 안 symlink이고 대상이 루트 밖이면 무시된다
 *   (오류 아님). 루트 안 경로는 그대로 수집된다.
 * - symlink는 테스트 런타임에 tmp 픽스처 안에서만 생성한다. 실제 홈은 읽지 않는다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AdapterOutput, ScanContext } from '../../src/context';
import { createSafeFs } from '../../src/core/safe-fs';
import { scanPlugins } from '../../src/adapters/claude-code/plugins';

// test/adapters/에서 저장소 루트까지 5단계 위다. scanner 패키지의 .tmp를 쓴다.
const repoRoot = fileURLToPath(new URL('../../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');
const tmpRoots: string[] = [];

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

function skillMd(name: string): string {
  return ['---', `name: ${name}`, 'description: symlink 무시 검증용 skill', '---', '# 본문'].join('\n');
}

/** 최소 픽스처 홈: 플러그인 1개 + 루트 밖을 가리키는 루트 안 symlink. */
async function makeHome(): Promise<{ home: string; outside: string }> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, 'sym-'));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');
  const outside = join(tmp, 'outside');
  const root = join(home, '.claude', 'plugins', 'cache', 'mkt', 'sym', '1.0.0');
  await mkdir(join(root, '.claude-plugin'), { recursive: true });
  await mkdir(join(root, 'skills', 'ok-skill'), { recursive: true });
  await mkdir(join(root, 'extra-skills', 'real-extra'), { recursive: true });
  await mkdir(join(outside, 'out-skill'), { recursive: true });
  await mkdir(join(home, '.claude', 'plugins'), { recursive: true });
  await writeFile(join(root, 'skills', 'ok-skill', 'SKILL.md'), skillMd('ok-skill'), 'utf8');
  await writeFile(join(root, 'extra-skills', 'real-extra', 'SKILL.md'), skillMd('real-extra'), 'utf8');
  await writeFile(join(outside, 'out-skill', 'SKILL.md'), skillMd('out-skill'), 'utf8');
  await writeFile(
    join(root, '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'sym', description: 'symlink 무시 검증용 플러그인', skills: ['extra-skills', 'outside-link'] }),
    'utf8',
  );
  await symlink(outside, join(root, 'outside-link'), 'dir');
  await writeFile(
    join(home, '.claude', 'plugins', 'installed_plugins.json'),
    JSON.stringify({ version: 2, plugins: { 'sym@mkt': [{ scope: 'user', installPath: root, version: '1.0.0' }] } }),
    'utf8',
  );
  return { home, outside };
}

describe('플러그인 루트 밖 symlink 무시(리뷰 8)', () => {
  let ctx: ScanContext;
  let out: AdapterOutput;
  let outside: string;

  beforeAll(async () => {
    const made = await makeHome();
    outside = made.outside;
    ctx = { home: made.home, homeReal: realpathSync(made.home), fs: createSafeFs(), now: () => new Date('2026-01-01T00:00:00Z') };
    out = await scanPlugins(ctx, { kind: 'global' });
  });

  it('루트 안 경로는 그대로 수집된다(실 skill 2개)', () => {
    const names = out.nodes.filter((n) => n.kind === 'skill').map((n) => n.name);
    expect(names).toContain('ok-skill');
    expect(names).toContain('real-extra');
  });

  it('루트 밖을 가리키는 symlink 경로는 노드 없이 무시된다(오류 아님)', () => {
    expect(out.nodes.some((n) => n.name === 'out-skill')).toBe(false);
    expect(out.errors).toHaveLength(0);
    const plugin = out.nodes.find((n) => n.kind === 'plugin');
    const note = plugin && 'occurrences' in plugin ? (plugin.occurrences[0]?.evidence[0]?.note ?? '') : '';
    expect(note).toContain('루트 밖');
  });

  it('루트 밖 대상에 파일 접근 기록이 없다', () => {
    expect(ctx.fs.accessLog.some((p) => p.startsWith(outside))).toBe(false);
  });
});
