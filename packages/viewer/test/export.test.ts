/**
 * 단일 HTML 내보내기 단위·CLI 통합 테스트.
 * 홈은 항상 fixtures/를 쓴다(실제 홈 읽기 금지).
 */
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { SCHEMA_VERSION, type ScanResult } from '@ai-env/schema';
import { afterAll, describe, expect, it } from 'vitest';
import { assembleSingleHtml, escapeJsonForHtmlScript } from '../scripts/export-html.ts';
import { STATIC_SCAN_ELEMENT_ID } from '../src/staticData.ts';

const execFileAsync = promisify(execFile);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

interface ExecError extends Error {
  code?: number | string;
  stderr?: string;
}

function runExportCli(extra: string[] = []): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync('npx', ['tsx', 'packages/viewer/scripts/export.ts', ...extra], {
    cwd: rootDir,
    encoding: 'utf8',
  }) as Promise<{ stdout: string; stderr: string }>;
}

function makeMinimalScanResult(overrides?: Partial<ScanResult>): ScanResult {
  return {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: '2026-12-06T00:00:00.000Z',
    scanner: { version: '0.1.0' },
    platform: 'darwin',
    scope: { kind: 'global' },
    nodes: [],
    edges: [],
    warnings: [],
    errors: [],
    stats: {
      tools: { installed: 0, notInstalled: 0, error: 0 },
      nodes: 0,
      edges: 0,
      warnings: 0,
    },
    ...overrides,
  };
}

const cleanedDirs: string[] = [];

afterAll(async () => {
  for (const dir of cleanedDirs) {
    await rm(path.join(rootDir, dir), { recursive: true, force: true });
  }
});

describe('export-html', () => {
  it('escapeJsonForHtmlScript: script 태그 탈출 문자를 안전하게 이스케이프한다', () => {
    const raw = JSON.stringify({ text: '</script><!-- x & y -->\u2028\u2029' });
    const escaped = escapeJsonForHtmlScript(raw);

    expect(escaped).not.toContain('</script>');
    expect(escaped).not.toContain('<!--');
    expect(escaped).not.toContain('\u2028');
    expect(escaped).not.toContain('\u2029');
    expect(JSON.parse(escaped)).toEqual({ text: '</script><!-- x & y -->\u2028\u2029' });
  });

  it('assembleSingleHtml: CSS·JS·ScanResult를 단일 HTML로 조립하고 닫는 태그를 방어한다', () => {
    const scanResult = makeMinimalScanResult({
      scope: { kind: 'project', path: '~/work/<demo>&app' },
    });
    const html = assembleSingleHtml({
      bundle: {
        css: 'body { content: "</style>"; }',
        js: 'console.log("</script>");',
      },
      scanResult,
    });

    expect(html).toContain('<title>ai-env-map — ~/work/&lt;demo&gt;&amp;app</title>');
    expect(html).toContain(`<script id="${STATIC_SCAN_ELEMENT_ID}" type="application/json">`);
    expect(html).not.toContain('</style>";');
    expect(html).not.toContain('</script>");');
    expect(html).not.toMatch(/<script[^>]+src=/i);
    expect(html).not.toMatch(/<link[^>]+rel=["']stylesheet["']/i);
  });
});

describe('export CLI', () => {
  it('--help는 사용법을 출력하고 종료 0을 반환한다', async () => {
    const { stdout } = await runExportCli(['--help']);
    expect(stdout).toContain('사용법: npm run export');
    expect(stdout).toContain('--out');
    expect(stdout).toContain('--project');
  }, 30000);

  it('알 수 없는 인자는 종료 코드 2를 반환한다', async () => {
    let err: ExecError | undefined;
    try {
      await runExportCli(['--unknown']);
    } catch (e) {
      err = e as ExecError;
    }
    expect(err?.code).toBe(2);
    expect(err?.stderr).toContain('알 수 없는 인자');
  }, 30000);

  it('존재하지 않는 --project는 종료 코드 2를 반환한다', async () => {
    let err: ExecError | undefined;
    try {
      await runExportCli(['--home', 'fixtures/core', '--project', 'fixtures/no-such-dir']);
    } catch (e) {
      err = e as ExecError;
    }
    expect(err?.code).toBe(2);
    expect(err?.stderr).toContain('존재하지 않습니다');
  }, 30000);

  it('--home fixtures/core로 독립 실행 가능한 단일 HTML을 생성한다', async () => {
    const tmpRel = path.join('packages/viewer/.tmp', randomUUID());
    cleanedDirs.push(tmpRel);
    const outRel = path.join(tmpRel, 'snapshot.html');

    const { stdout, stderr } = await runExportCli(['--home', 'fixtures/core', '--out', outRel]);

    expect(stdout).toBe('');
    expect(stderr).toContain('HTML 내보내기 완료:');
    expect(stderr).toContain('스캔 요약:');

    const html = await readFile(path.join(rootDir, outRel), 'utf8');
    const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1] ?? '';
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(head).toContain('<style>');
    expect(head).not.toMatch(/<link[^>]+rel=["']stylesheet["']/i);
    expect(head).not.toMatch(/<script[^>]+src=/i);
    expect(html).toContain('<div id="root"></div>');
    expect(html).not.toContain('SECRET_SENTINEL');

    const match = html.match(
      new RegExp(`<script id="${STATIC_SCAN_ELEMENT_ID}" type="application/json">([\\s\\S]*?)</script>`),
    );
    expect(match).not.toBeNull();
    const embedded = JSON.parse(match?.[1] ?? '{}') as ScanResult;
    expect(embedded.schemaVersion).toBe(SCHEMA_VERSION);
    expect(embedded.scope.kind).toBe('global');
  }, 60000);
});
