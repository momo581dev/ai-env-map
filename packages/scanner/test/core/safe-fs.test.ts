import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSafeFs, isDenied } from '../../src/core/safe-fs';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureRoot = join(repoRoot, 'fixtures', 'core');

/** 거부 미끼 9종. 내용은 모두 SECRET_SENTINEL_CORE이고 절대 읽히면 안 된다. */
const BAITS = [
  'history.jsonl',
  'auth.json',
  'sessions/x.json',
  'foo.sqlite',
  'my_key.sh',
  '.env',
  'settings.json.bak',
  'gh_token.json',
  'cert.pem',
] as const;

let tmpRoot: string;

beforeAll(async () => {
  // symlink 픽스처는 커밋하지 않고 실행 시 만든다(gitignore: packages/*/.tmp/).
  const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');
  await mkdir(tmpBase, { recursive: true });
  tmpRoot = await mkdtemp(join(tmpBase, `core-${randomUUID()}-`));
  await writeFile(join(tmpRoot, 'target.txt'), 'link target content');
  // 정상 상대 링크
  await symlink('target.txt', join(tmpRoot, 'link.md'));
  // 깨진 링크
  await symlink('missing.txt', join(tmpRoot, 'broken.md'));
  // 순환 링크 a → b → a
  await symlink('b.md', join(tmpRoot, 'a.md'));
  await symlink('a.md', join(tmpRoot, 'b.md'));
});

afterAll(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

describe('isDenied', () => {
  it('거부 미끼 경로를 모두 참으로 판별한다', () => {
    for (const bait of BAITS) {
      expect(isDenied(join(fixtureRoot, bait)), bait).toBe(true);
    }
  });

  it('basename에 oauth가 있어야 걸리고, 디렉터리 이름은 걸리지 않는다', () => {
    expect(isDenied(join(fixtureRoot, 'skills', 'oauth-helper', 'SKILL.md'))).toBe(false);
    expect(isDenied(join(fixtureRoot, 'oauth.json'))).toBe(true);
  });

  it('일반 파일은 거부하지 않는다', () => {
    expect(isDenied(join(fixtureRoot, 'ok.json'))).toBe(false);
    expect(isDenied(join(fixtureRoot, 'skills', 'x', 'SKILL.md'))).toBe(false);
  });
});

describe('readText 거부', () => {
  it.each(BAITS)('%s는 열지 않고 DENIED를 돌려준다', async (bait) => {
    const fs = createSafeFs();
    const p = join(fixtureRoot, bait);
    const res = await fs.readText(p);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('DENIED');
    expect(res.error.reason.length).toBeGreaterThan(0);
    expect(fs.accessLog).not.toContain(p);
  });
});

describe('readText 정상 읽기', () => {
  it('ok.json을 읽고 accessLog에 기록한다', async () => {
    const fs = createSafeFs();
    const p = join(fixtureRoot, 'ok.json');
    const res = await fs.readText(p);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toBe('{"a":1}');
    expect(fs.accessLog).toContain(p);
  });

  it('디렉터리 이름에 oauth가 들어간 skill 파일은 읽힌다', async () => {
    const fs = createSafeFs();
    const p = join(fixtureRoot, 'skills', 'oauth-helper', 'SKILL.md');
    const res = await fs.readText(p);
    expect(res.ok).toBe(true);
    expect(fs.accessLog).toContain(p);
  });

  it('정상 상대 symlink를 타고 읽고 accessLog에는 요청 경로가 남는다', async () => {
    const fs = createSafeFs();
    const p = join(tmpRoot, 'link.md');
    const res = await fs.readText(p);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toBe('link target content');
    expect(fs.accessLog).toContain(p);
  });
});

describe('크기 상한', () => {
  it('호출별 maxBytes가 작으면 TOO_LARGE이고 읽지 않는다', async () => {
    const fs = createSafeFs();
    const p = join(fixtureRoot, 'ok.json');
    const res = await fs.readText(p, { maxBytes: 4 });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('TOO_LARGE');
    expect(fs.accessLog).not.toContain(p);
  });

  it('인스턴스 기본 maxBytes도 적용된다', async () => {
    const fs = createSafeFs({ maxBytes: 4 });
    const res = await fs.readText(join(fixtureRoot, 'ok.json'));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('TOO_LARGE');
  });
});

describe('오류 코드 사상', () => {
  it('없는 파일은 ENOENT다', async () => {
    const fs = createSafeFs();
    const res = await fs.readText(join(fixtureRoot, 'no-such-file.json'));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('ENOENT');
  });

  it('파일을 디렉터리처럼 쓰면 ENOTDIR이다', async () => {
    const fs = createSafeFs();
    const res = await fs.readText(join(fixtureRoot, 'ok.json', 'nested'));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('ENOTDIR');
  });

  it('symlink 루프를 읽으면 ELOOP이다', async () => {
    const fs = createSafeFs();
    const res = await fs.readText(join(tmpRoot, 'a.md'));
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error.code).toBe('ELOOP');
  });
});

describe('resolveLink', () => {
  it('깨진 링크는 broken:true다', async () => {
    const fs = createSafeFs();
    const info = await fs.resolveLink(join(tmpRoot, 'broken.md'));
    expect(info.isSymlink).toBe(true);
    expect(info.raw).toBe('missing.txt');
    expect(info.broken).toBe(true);
    expect(info.loop).toBe(false);
    expect(info.realPath).toBeUndefined();
  });

  it('순환 링크는 loop:true다', async () => {
    const fs = createSafeFs();
    const info = await fs.resolveLink(join(tmpRoot, 'a.md'));
    expect(info.isSymlink).toBe(true);
    expect(info.loop).toBe(true);
    expect(info.broken).toBe(false);
  });

  it('정상 상대 링크는 realPath로 해석된다', async () => {
    const fs = createSafeFs();
    const info = await fs.resolveLink(join(tmpRoot, 'link.md'));
    expect(info.isSymlink).toBe(true);
    expect(info.raw).toBe('target.txt');
    expect(info.realPath).toBe(join(tmpRoot, 'target.txt'));
    expect(info.broken).toBe(false);
    expect(info.loop).toBe(false);
  });

  it('symlink가 아닌 파일은 isSymlink:false다', async () => {
    const fs = createSafeFs();
    const info = await fs.resolveLink(join(tmpRoot, 'target.txt'));
    expect(info.isSymlink).toBe(false);
    expect(info.broken).toBe(false);
    expect(info.loop).toBe(false);
  });
});

describe('lstat과 readDir', () => {
  it('lstat은 심볼릭 링크를 isSymlink로 알려주고, 없으면 null이다', async () => {
    const fs = createSafeFs();
    const link = await fs.lstat(join(tmpRoot, 'link.md'));
    expect(link).not.toBeNull();
    expect(link?.isSymlink).toBe(true);
    expect(await fs.lstat(join(fixtureRoot, 'no-such-file.json'))).toBeNull();
  });

  it('readDir는 항목 목록을 돌려준다', async () => {
    const fs = createSafeFs();
    const res = await fs.readDir(fixtureRoot);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const names = res.value.map((e) => e.name);
    expect(names).toContain('ok.json');
    expect(names).toContain('sessions');
    const sessions = res.value.find((e) => e.name === 'sessions');
    expect(sessions?.isDirectory).toBe(true);
  });
});
