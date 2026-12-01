/**
 * Codex CLI 설정 파일 읽기(6단계).
 *
 * - `<home>/.codex/config.toml`만 정확히 지정해 연다(parseToml).
 *   `custom.config.toml`, `config.toml.bak`, `config.toml.backup.*` 등 다른
 *   이름은 절대 열지 않는다(design.md 6절 화이트리스트 읽기).
 * - 읽는 키는 호출부가 화이트리스트(model, model_reasoning_effort, notify,
 *   mcp_servers, plugins, marketplaces, features, projects)로 제한한다.
 * - ENOENT는 없음(오류 아님). 읽기 실패는 ScanError, 파싱 실패는 ScanError +
 *   parse-error 경고를 내고 계속 진행한다.
 * - tomlHeaderLine은 smol-toml이 위치를 주지 않아 원문에서 헤더 줄을 찾는
 *   best-effort 헬퍼다. 원문 텍스트는 줄 번호 계산 후 버린다.
 */
import { join } from 'node:path';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toDisplay } from '../../core/paths';
import { parseToml } from '../../core/parsers';

const ADAPTER_ID = 'codex' as const;

/** 파싱에 성공한 config.toml 하나. text는 줄 번호 계산에만 쓰고 저장해선 안 된다. */
export interface CodexConfig {
  /** 설정 파일 절대경로. */
  file: string;
  /** DisplayPath(`~/...`). */
  display: string;
  /** 원문 텍스트(tomlHeaderLine 줄 번호 계산용). 사용 후 참조를 버린다. */
  text: string;
  /** 파싱 결과(객체). */
  value: Record<string, unknown>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** TOML 헤더(`[mcp_servers.xcode]`, `[plugins."p1@mk"]`)가 있는 1-based 줄 번호. */
export function tomlHeaderLine(text: string, header: string): number | undefined {
  const escaped = header.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^\\s*${escaped}\\s*(#.*)?$`);
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i] ?? '')) return i + 1;
  }
  return undefined;
}

/**
 * `~/.codex/config.toml`을 읽고 파싱한다.
 * ENOENT는 undefined. 읽기 실패는 ScanError만, 파싱 실패는 ScanError +
 * parse-error 경고를 내고 undefined를 돌려준다.
 */
export async function readCodexConfig(ctx: ScanContext, emitter: Emitter): Promise<CodexConfig | undefined> {
  const abs = join(ctx.home, '.codex', 'config.toml');
  const display = toDisplay(abs, ctx);
  const res = await ctx.fs.readText(abs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: display,
        code: toScanErrorCode(res.error.code),
        reason: '설정 파일을 읽지 못했습니다',
      });
    }
    return undefined;
  }
  const parsed = parseToml(res.value);
  if (!parsed.ok) {
    emitter.error({
      adapter: ADAPTER_ID,
      path: display,
      code: 'PARSE',
      ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}),
      ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}),
      reason: '설정 파일을 해석하지 못했습니다',
    });
    emitter.warn({
      kind: 'parse-error',
      severity: 'warning',
      message: `설정 파일을 해석하지 못했습니다: ${display}`,
      nodeIds: [`tool:${ADAPTER_ID}`],
      evidence: [{ file: display }],
    });
    return undefined;
  }
  if (!isRecord(parsed.value)) return undefined;
  return { file: abs, display, text: res.value, value: parsed.value };
}

/** `[features]`의 boolean 값만 모은다. 값 존재 여부만 의미가 있다(design.md 4절). */
export function featuresOf(value: Record<string, unknown>): Record<string, boolean> | undefined {
  const features = value['features'];
  if (!isRecord(features)) return undefined;
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(features)) {
    if (typeof v === 'boolean') out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * `notify`(문자열 배열)에 Orca 에이전트 hook 흔적(`.orca/agent-hooks`)이 있는지.
 * 배열 값 자체는 반환하지 않는다(저장 금지, design.md 5절).
 */
export function notifyHasOrca(value: Record<string, unknown>): boolean {
  const notify = value['notify'];
  if (!Array.isArray(notify)) return false;
  return notify.some((v) => typeof v === 'string' && v.includes('.orca/agent-hooks'));
}

/** 문자열 키 하나(예: model). 문자열이 아니거나 빈 문자열이면 undefined. */
export function stringKey(value: Record<string, unknown>, key: string): string | undefined {
  const v = value[key];
  return typeof v === 'string' && v !== '' ? v : undefined;
}
