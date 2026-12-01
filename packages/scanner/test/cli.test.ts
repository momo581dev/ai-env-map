/**
 * CLI 테스트: `npx tsx packages/scanner/src/cli.ts`를 child_process로 실행해
 * 종료 코드·stderr 요약·stdout JSON·--out 파일 생성·인자 오류를 검증한다.
 * 홈은 항상 fixtures/를 쓴다(실제 홈 읽기 금지).
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

interface ExecError extends Error {
  code?: number | string;
  stderr?: string;
}

function runCli(extra: string[] = []): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('npx', ['tsx', 'packages/scanner/src/cli.ts', ...extra], {
    cwd: rootDir,
    encoding: 'utf8',
  }) as Promise<{ stdout: string; stderr: string }>;
}

const cleanedDirs: string[] = [];

afterAll(async () => {
  for (const dir of cleanedDirs) {
    await rm(path.join(rootDir, dir), { recursive: true, force: true });
  }
});

describe('cli', () => {
  it('--home fixtures/core로 스캔해 종료 0과 stdout JSON을 낸다', async () => {
    const { stdout, stderr } = await runCli(['--home', 'fixtures/core']);

    expect(stderr.startsWith('스캔 완료:')).toBe(true);
    const result = JSON.parse(stdout);
    expect(result.schemaVersion).toBe(1);
    expect(result.scanner.version).toBe('0.1.0');
    const all = stdout + stderr;
    expect(all).not.toContain('SECRET_SENTINEL');
    expect(all).not.toContain('dummy');
  }, 60000);

  it('--out 파일이 없으면 상위 디렉터리를 만들고 JSON을 쓴다', async () => {
    const tmpRel = path.join('packages/scanner/.tmp', randomUUID());
    cleanedDirs.push(tmpRel);
    const outRel = path.join(tmpRel, 'scan.json');

    const { stdout, stderr } = await runCli(['--home', 'fixtures/core', '--out', outRel]);

    expect(stderr.startsWith('스캔 완료:')).toBe(true);
    expect(stdout).toBe('');
    const written = JSON.parse(await readFile(path.join(rootDir, outRel), 'utf8'));
    expect(written.schemaVersion).toBe(1);
  }, 60000);

  it('알 수 없는 인자는 종료 코드 2와 stderr 한국어 메시지를 낸다', async () => {
    let error: ExecError | undefined;
    try {
      await runCli(['--home', 'fixtures/core', '--bogus']);
    } catch (e) {
      error = e as ExecError;
    }
    expect(error).toBeDefined();
    expect(error?.code).toBe(2);
    expect(error?.stderr).toContain('알 수 없는 인자');
  }, 60000);

  it('존재하지 않는 --project 경로는 종료 코드 2로 거절한다', async () => {
    let error: ExecError | undefined;
    try {
      await runCli(['--home', 'fixtures/core', '--project', 'fixtures/does-not-exist']);
    } catch (e) {
      error = e as ExecError;
    }
    expect(error).toBeDefined();
    expect(error?.code).toBe(2);
    expect(error?.stderr).toContain('존재하지 않습니다');
  }, 60000);

  it('--help는 종료 0과 사용법을 stdout으로 낸다', async () => {
    const { stdout, stderr } = await runCli(['--help']);
    expect(stdout).toContain('사용법');
    expect(stderr).toBe('');
  }, 60000);
});
