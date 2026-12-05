/**
 * 단일 HTML 내보내기 CLI. `npm run export`가 이 파일을 tsx로 실행한다.
 *
 * - `--out <file>`: 출력 HTML 경로 (기본: output/ai-env-map.html).
 * - `--project <path>`: 프로젝트 경로를 함께 스캔 (기본: 전역만, ~ 경로 지원).
 * - `--home <path>`: 숨김 옵션. 테스트용 홈 대체 (기본: os.homedir()).
 * - `--help`: 도움말.
 * - 인자 오류·존재하지 않는 --project는 stderr + 종료 코드 2.
 * - 예기치 못한 예외는 메시지 원문을 노출하지 않고 종료 코드 1.
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { runScan } from '@ai-env/scanner';
import { assembleSingleHtml, buildViewerBundle } from './export-html.ts';

const DEFAULT_OUT = 'output/ai-env-map.html';

const USAGE = [
  '사용법: npm run export -- [옵션]',
  '',
  '옵션:',
  `  --out <file>      출력할 단일 HTML 경로 (기본: ${DEFAULT_OUT})`,
  '  --project <path>  프로젝트 경로를 함께 스캔 (기본: 전역만)',
  '  --help            이 도움말 표시',
  '',
].join('\n');

interface ParsedArgs {
  help: boolean;
  project?: string;
  out?: string;
  home?: string;
}

function parseArgs(argv: string[]): { ok: true; args: ParsedArgs } | { ok: false; message: string } {
  const args: ParsedArgs = { help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i] ?? '';
    if (arg === '--help') {
      args.help = true;
      continue;
    }
    if (arg === '--project' || arg === '--out' || arg === '--home') {
      const value = argv[i + 1];
      if (value === undefined) {
        return { ok: false, message: `오류: ${arg}에는 값이 필요합니다.` };
      }
      i += 1;
      if (arg === '--project') args.project = value;
      else if (arg === '--out') args.out = value;
      else args.home = value;
      continue;
    }
    return { ok: false, message: `오류: 알 수 없는 인자입니다: ${arg}` };
  }
  return { ok: true, args };
}

function expandTilde(input: string, home: string): string {
  if (input === '~') return home;
  if (input.startsWith('~/')) return join(home, input.slice(2));
  return input;
}

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    process.stderr.write(parsed.message + '\n');
    return 2;
  }
  const { args } = parsed;
  if (args.help) {
    process.stdout.write(USAGE);
    return 0;
  }

  const home = resolve(args.home ?? homedir());
  let project: string | undefined;
  if (args.project !== undefined) {
    project = resolve(expandTilde(args.project, home));
    try {
      const st = await stat(project);
      if (!st.isDirectory()) {
        process.stderr.write(`오류: --project 경로가 디렉터리가 아닙니다: ${args.project}\n`);
        return 2;
      }
    } catch {
      process.stderr.write(`오류: 프로젝트 경로가 존재하지 않습니다: ${args.project}\n`);
      return 2;
    }
  }

  const outPath = resolve(expandTilde(args.out ?? DEFAULT_OUT, home));
  const viewerRoot = fileURLToPath(new URL('..', import.meta.url));

  try {
    const [scanResult, bundle] = await Promise.all([
      runScan({ home, project }),
      buildViewerBundle(viewerRoot),
    ]);
    const html = assembleSingleHtml({ bundle, scanResult });
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, html, 'utf8');

    const { tools, nodes, edges, warnings } = scanResult.stats;
    const total = tools.installed + tools.notInstalled + tools.error;
    process.stderr.write(
      `HTML 내보내기 완료: ${outPath}\n` +
        `스캔 요약: 도구 ${total}(설치 ${tools.installed}/미설치 ${tools.notInstalled}/오류 ${tools.error}), ` +
        `노드 ${nodes}, 관계 ${edges}, 경고 ${warnings}\n`,
    );
    return 0;
  } catch {
    process.stderr.write('HTML 내보내기 실패: 알 수 없는 오류가 발생했습니다\n');
    return 1;
  }
}

process.exitCode = await main();
