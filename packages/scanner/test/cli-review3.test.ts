/**
 * CLI 리뷰: --project가 파일이면 디렉터리가 아니라는 stderr + 종료 코드 2.
 * 홈·프로젝트 모두 fixtures/를 쓴다(실제 홈 읽기 금지).
 */
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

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

describe('cli --project 디렉터리 검증 (리뷰)', () => {
  it('--project가 파일이면 종료 코드 2와 "디렉터리가 아닙니다"를 낸다', async () => {
    let error: ExecError | undefined;
    try {
      await runCli(['--home', 'fixtures/core', '--project', 'fixtures/core/ok.json']);
    } catch (e) {
      error = e as ExecError;
    }
    expect(error).toBeDefined();
    expect(error?.code).toBe(2);
    expect(error?.stderr).toContain('디렉터리가 아닙니다');
  }, 60000);

  it('존재하지 않는 --project는 여전히 "존재하지 않습니다"와 종료 코드 2', async () => {
    let error: ExecError | undefined;
    try {
      await runCli(['--home', 'fixtures/core', '--project', 'fixtures/no-such-dir']);
    } catch (e) {
      error = e as ExecError;
    }
    expect(error?.code).toBe(2);
    expect(error?.stderr).toContain('존재하지 않습니다');
  }, 60000);
});
