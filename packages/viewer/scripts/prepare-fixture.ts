/**
 * dev:fixture 준비 스크립트.
 *
 * fixtures/combined를 packages/viewer/.tmp/fixture-home으로 실체화하고,
 * installed_plugins.json의 __HOME__ 토큰을 실제 경로로 치환하며,
 * 깨진 symlink(.claude/skills/broken → ../nowhere)를 만든다.
 * scanner 테스트 헬퍼(packages/scanner/test/helpers/combined-fixture.ts)의
 * 방식과 같다. 실제 홈은 읽지 않는다.
 */
import { cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const viewerRoot = fileURLToPath(new URL('..', import.meta.url));
const repoRoot = join(viewerRoot, '..', '..');
const fixtureHome = join(repoRoot, 'fixtures', 'combined');
const target = join(viewerRoot, '.tmp', 'fixture-home');

await rm(target, { recursive: true, force: true });
await cp(fixtureHome, target, { recursive: true });

const installed = join(target, '.claude', 'plugins', 'installed_plugins.json');
const text = await readFile(installed, 'utf8');
await writeFile(installed, text.replaceAll('__HOME__', target), 'utf8');

await mkdir(join(target, '.claude', 'skills'), { recursive: true });
await symlink('../nowhere', join(target, '.claude', 'skills', 'broken'));

console.log(target);
