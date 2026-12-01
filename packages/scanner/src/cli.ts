/**
 * 스캔 CLI. `npm run scan`이 이 파일을 tsx로 실행한다.
 *
 * - `--project <path>`: 프로젝트 범위(디렉터리 검증. 없거나 디렉터리가
 *   아니면 종료 코드 2).
 * - `--out <file>`: 결과를 파일로 저장(상위 디렉터리 자동 생성).
 * - `--home <path>`: 숨김 옵션. 테스트용 홈 대체(기본 os.homedir()).
 * - `--help`: 도움말.
 * - 알 수 없는 인자·값 누락·존재하지 않는 --project·파일인 --project는
 *   stderr + 종료 코드 2.
 * - 어댑터 오류가 있어도 종료 코드 0. 예기치 못한 예외는 `스캔 실패`
 *   한 줄만 남기고 종료 코드 1(메시지 원문 출력 금지).
 */
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { runScan } from './runner';

const USAGE = [
  '사용법: npm run scan -- [옵션]',
  '',
  '옵션:',
  '  --project <path>  프로젝트 경로를 함께 스캔 (기본: 전역만)',
  '  --out <file>      결과를 파일로 저장 (미지정 시 stdout)',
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
    project = resolve(args.project);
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
  const out = args.out !== undefined ? resolve(args.out) : undefined;

  try {
    const result = await runScan({ home, project });
    const json = JSON.stringify(result, null, 2);
    if (out !== undefined) {
      await mkdir(dirname(out), { recursive: true });
      await writeFile(out, json + '\n', 'utf8');
    } else {
      process.stdout.write(json + '\n');
    }
    const { tools, nodes, edges, warnings } = result.stats;
    const total = tools.installed + tools.notInstalled + tools.error;
    process.stderr.write(
      `스캔 완료: 도구 ${total}(설치 ${tools.installed}/미설치 ${tools.notInstalled}/오류 ${tools.error}), ` +
        `노드 ${nodes}, 관계 ${edges}, 경고 ${warnings}\n`,
    );
    return 0;
  } catch {
    // 예기치 못한 예외: 메시지 원문은 출력하지 않는다.
    process.stderr.write('스캔 실패: 알 수 없는 오류가 발생했습니다\n');
    return 1;
  }
}

process.exitCode = await main();
