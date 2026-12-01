import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SkillNode } from '@ai-env/schema';
import { createSafeFs } from '../../src/core/safe-fs';
import { scanSkillsDir } from '../../src/core/skills';
import { skillNodeId, toolNodeId } from '../../src/core/ids';
import type { AdapterOutput, ScanContext } from '../../src/context';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureRoot = join(repoRoot, 'fixtures', 'core2');
const skillsDir = join(fixtureRoot, 'skills');

let tmpRoot: string;
const ctx: ScanContext = {
  home: fixtureRoot,
  homeReal: realpathSync(fixtureRoot),
  fs: createSafeFs(),
  now: () => new Date('2026-01-01T00:00:00Z'),
};

const owner = {
  owner: 'claude-code' as const,
  ownerNodeId: toolNodeId('claude-code'),
  scope: 'global' as const,
  badge: 'global' as const,
};

function skillNodes(out: AdapterOutput): SkillNode[] {
  return out.nodes.filter((n): n is SkillNode => n.kind === 'skill');
}

function nodeNames(out: AdapterOutput): string[] {
  return skillNodes(out).map((n) => n.name).sort();
}

beforeAll(async () => {
  // symlink 픽스처는 커밋하지 않고 실행 시 만든다(gitignore: packages/*/.tmp/).
  const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');
  await mkdir(tmpBase, { recursive: true });
  tmpRoot = await mkdtemp(join(tmpBase, `skills2-${randomUUID()}-`));
  // 정상 상대 링크 → fixtures/core2/skills/alpha (두 엔트리가 같은 실체를 가리킨다)
  await symlink(relative(tmpRoot, join(skillsDir, 'alpha')), join(tmpRoot, 'link-alpha'));
  await symlink(relative(tmpRoot, join(skillsDir, 'alpha')), join(tmpRoot, 'link-alpha2'));
  // 깨진 링크
  await symlink('no-such-target', join(tmpRoot, 'broken-link'));
  // 순환 링크 a → b → a
  await symlink('loop-b', join(tmpRoot, 'loop-a'));
  await symlink('loop-a', join(tmpRoot, 'loop-b'));
});

afterAll(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

describe('scanSkillsDir (픽스처 디렉터리)', () => {
  it('SKILL.md가 없는 폴더와 숨김 skill은 기본적으로 제외된다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, owner);
    expect(nodeNames(out)).toEqual(['alpha', 'bad-yaml', 'long', 'multi']);
  });

  it('includeHidden이면 숨김 skill도 포함되고 hidden:true다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, { ...owner, includeHidden: true });
    const hidden = skillNodes(out).find((n) => n.dirName === '.hidden-one');
    expect(hidden).toBeDefined();
    expect(hidden?.hidden).toBe(true);
    expect(hidden?.frontmatterName).toBe('hidden-one');
  });

  it('skill 노드는 frontmatter name·realPath·occurrence를 채운다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, owner);
    const alpha = skillNodes(out).find((n) => n.name === 'alpha');
    expect(alpha).toBeDefined();
    expect(alpha?.id).toBe(skillNodeId('~/skills/alpha'));
    expect(alpha?.realPath).toBe('~/skills/alpha');
    expect(alpha?.dirName).toBe('alpha');
    expect(alpha?.frontmatterName).toBe('alpha');
    expect(alpha?.hidden).toBe(false);
    expect(alpha?.description).toBe('알파 skill 설명');
    const occ = alpha?.occurrences[0];
    expect(occ?.path.path).toBe('~/skills/alpha');
    expect(occ?.path.isSymlink).toBe(false);
    expect(occ?.evidence[0]?.file).toBe('~/skills/alpha');
  });

  it('여러 줄 description은 한 줄로 접히고 500자를 넘지 않는다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, owner);
    const multi = skillNodes(out).find((n) => n.name === 'multi');
    const long = skillNodes(out).find((n) => n.name === 'long');
    expect(multi?.description).toBe('여러 줄에 걸친 설명이다.');
    expect(long?.description).toHaveLength(500);
  });

  it('bad-yaml은 parse-error 경고와 함께 dirName 노드로 유지된다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, owner);
    const bad = skillNodes(out).find((n) => n.dirName === 'bad-yaml');
    expect(bad).toBeDefined();
    expect(bad?.name).toBe('bad-yaml');
    expect(bad?.frontmatterName).toBeUndefined();
    expect(bad?.description).toBeUndefined();
    const warning = out.warnings.find((w) => w.kind === 'parse-error');
    expect(warning).toBeDefined();
    expect(warning?.severity).toBe('warning');
    expect(warning?.nodeIds).toContain(skillNodeId('~/skills/bad-yaml'));
    expect(warning?.evidence[0]?.file).toBe('~/skills/bad-yaml/SKILL.md');
  });

  it('각 skill에 owner → skill contains 엣지가 있고, linksTo 엣지는 없다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, owner);
    const containsTo = (realPath: string) =>
      out.edges.some((e) => e.kind === 'contains' && e.from === owner.ownerNodeId && e.to === skillNodeId(realPath));
    for (const realPath of ['~/skills/alpha', '~/skills/multi', '~/skills/long', '~/skills/bad-yaml']) {
      expect(containsTo(realPath), realPath).toBe(true);
    }
    expect(out.edges.some((e) => e.kind === 'linksTo')).toBe(false);
  });

  it('본문 비밀값은 결과 어디에도 남지 않는다', async () => {
    const out = await scanSkillsDir(ctx, skillsDir, owner);
    const json = JSON.stringify(out);
    expect(json).not.toContain('SECRET_SENTINEL_BODY');
    expect(json).not.toContain('본문은 저장되지 않는다');
  });
});

describe('scanSkillsDir (symlink 엔트리)', () => {
  it('정상 상대 링크는 실체 노드를 만들고 contains+linksTo 엣지를 낸다', async () => {
    const out = await scanSkillsDir(ctx, tmpRoot, owner);
    const skills = skillNodes(out);
    // 두 링크가 같은 실체를 가리키므로 노드는 하나
    expect(skills).toHaveLength(1);
    const alpha = skills[0];
    expect(alpha?.realPath).toBe('~/skills/alpha');
    expect(alpha?.name).toBe('alpha');
    // 같은 실체(다른 경유지)이므로 occurrence는 2개
    expect(alpha?.occurrences).toHaveLength(2);
    const first = alpha?.occurrences[0];
    expect(first?.path.isSymlink).toBe(true);
    expect(first?.path.path).toBe(join(tmpRoot, 'link-alpha'));
    expect(first?.path.linkTarget).toBeDefined();
    expect(alpha?.occurrences[1]?.path.path).toBe(join(tmpRoot, 'link-alpha2'));
    expect(
      out.edges.some((e) => e.kind === 'contains' && e.to === skillNodeId('~/skills/alpha') && e.confidence === 'confirmed'),
    ).toBe(true);
    expect(
      out.edges.some((e) => e.kind === 'linksTo' && e.to === skillNodeId('~/skills/alpha') && e.confidence === 'confirmed'),
    ).toBe(true);
  });

  it('깨진 링크·순환 링크는 broken-symlink 경고만 내고 노드를 만들지 않는다', async () => {
    const out = await scanSkillsDir(ctx, tmpRoot, owner);
    const broken = out.warnings.filter((w) => w.kind === 'broken-symlink');
    // broken-link 1개 + 순환 링크 루트 2개(loop-a, loop-b)
    expect(broken).toHaveLength(3);
    const files = broken.map((w) => w.evidence[0]?.file).sort();
    expect(files).toEqual([join(tmpRoot, 'broken-link'), join(tmpRoot, 'loop-a'), join(tmpRoot, 'loop-b')].sort());
    for (const w of broken) {
      expect(w.severity).toBe('warning');
      expect(w.message.length).toBeGreaterThan(0);
      expect(w.id).toMatch(/^broken-symlink:[0-9a-f]{12}$/);
    }
    // 링크 alpha 노드만 있고 깨진·순환 링크는 노드가 없다
    expect(skillNodes(out)).toHaveLength(1);
    expect(out.edges.filter((e) => e.kind === 'contains')).toHaveLength(1);
  });
});

describe('scanSkillsDir (디렉터리 오류)', () => {
  it('없는 디렉터리는 ScanError를 내놓고 노드 없이 끝난다', async () => {
    const out = await scanSkillsDir(ctx, join(fixtureRoot, 'no-such-dir'), owner);
    expect(out.nodes).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
    expect(out.errors).toHaveLength(1);
    expect(out.errors[0]?.adapter).toBe('claude-code');
    expect(out.errors[0]?.code).toBe('ENOENT');
    expect(out.errors[0]?.path).toBe('~/no-such-dir');
    expect(out.errors[0]?.reason.length).toBeGreaterThan(0);
  });
});
