/**
 * 리뷰 realpath 보정 테스트(묶음 1 후속).
 *
 * - SafeFs.realpath는 경로 전체(symlink 체인 포함)를 해석하고, 실패하면
 *   null을 돌려준다. 내용을 읽지 않으므로 accessLog에 남지 않는다.
 * - tmp 아래 real/ 디렉터리와 그 상위 경로를 가리키는 symlink alias → . 를
 *   만들어 `alias/real`과 `real`이 같은 realpath로 판정됨을 확인한다.
 *   plugin-registry의 projectPath 비교가 이 판정으로 바뀐 시나리오다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, symlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSafeFs } from '../../src/core/safe-fs';

// test/core/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

let tmpRoot: string;
let realDir: string;
let aliasPath: string;

beforeAll(async () => {
  await mkdir(tmpBase, { recursive: true });
  tmpRoot = await mkdtemp(join(tmpBase, `realpath-${randomUUID()}-`));
  // real/ 디렉터리와, tmp 자신(=real의 상위)을 가리키는 symlink alias → .
  realDir = join(tmpRoot, 'real');
  await mkdir(realDir, { recursive: true });
  aliasPath = join(tmpRoot, 'alias');
  await symlink('.', aliasPath);
});

afterAll(async () => {
  if (tmpRoot) await rm(tmpRoot, { recursive: true, force: true });
});

describe('SafeFs.realpath', () => {
  it('alias/real과 real이 같은 realpath로 판정된다', async () => {
    const fs = createSafeFs();
    const viaAlias = await fs.realpath(join(aliasPath, 'real'));
    const direct = await fs.realpath(realDir);
    expect(viaAlias).not.toBeNull();
    expect(direct).not.toBeNull();
    expect(viaAlias).toBe(direct);
    // symlink를 타지 않은 원문 경로와도 같다(해석 결과는 tmp 경로 자신).
    expect(viaAlias).toBe(realDir);
  });

  it('symlink가 아닌 경로는 원 경로를 그대로 돌려준다', async () => {
    const fs = createSafeFs();
    expect(await fs.realpath(tmpRoot)).toBe(tmpRoot);
  });

  it('없는 경로는 null이다', async () => {
    const fs = createSafeFs();
    expect(await fs.realpath(join(tmpRoot, 'no-such-dir'))).toBeNull();
  });

  it('내용 읽기가 아니므로 accessLog에 기록하지 않는다', async () => {
    const fs = createSafeFs();
    await fs.realpath(join(aliasPath, 'real'));
    expect(fs.accessLog).toHaveLength(0);
  });

  it('순환 symlink는 해석에 실패해 null이다', async () => {
    const a = join(tmpRoot, 'loop-a');
    const b = join(tmpRoot, 'loop-b');
    await symlink('loop-b', a);
    await symlink('loop-a', b);
    const fs = createSafeFs();
    expect(await fs.realpath(a)).toBeNull();
  });
});
