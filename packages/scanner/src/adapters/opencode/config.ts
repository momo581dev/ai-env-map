/**
 * opencode 설정 파일 탐색·파싱(5단계).
 *
 * - 파일명을 정확히 지정해서만 연다: `opencode.jsonc`, `opencode.json`.
 *   같은 폴더의 `*.before-*`, `temp_*.json`, `service.json`, `package*.json`,
 *   `bun.lock`, `node_modules`, `backup/`은 절대 열지 않는다.
 * - 둘 다 있으면 둘 다 파싱하고 최상위 키는 jsonc 우선으로 합친다.
 *   동시 존재는 오류가 아니다(우선순위는 미확인 사항 I1).
 * - 읽는 키는 호출자가 화이트리스트(model, small_model, provider, instructions,
 *   mcp, plugin)로 제한한다. 이 모듈은 파일 전체를 파싱해 value로 넘길 뿐
 *   키를 걸러두지 않는다.
 * - ENOENT는 없음(오류 아님). 읽기 실패는 ScanError, 파싱 실패는 ScanError +
 *   parse-error 경고를 내고 계속 진행한다.
 */
import { join } from 'node:path';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toDisplay } from '../../core/paths';
import { parseJsonc } from '../../core/parsers';

const ADAPTER_ID = 'opencode' as const;

/** 파싱에 성공한 설정 파일 하나. */
export interface ConfigSource {
  /** 설정 파일 절대경로. */
  file: string;
  /** DisplayPath(`~/...`). */
  display: string;
  /** 원문 텍스트(jsoncLineOf 줄 번호 계산용). */
  text: string;
  /** 파싱 결과(객체인 경우만 기록). */
  value: Record<string, unknown>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * 파일명을 정확히 지정한 설정 파일 하나를 읽는다.
 * ENOENT는 undefined. 읽기 실패는 ScanError만, 파싱 실패는 ScanError +
 * parse-error 경고를 내고 undefined를 돌려준다.
 */
async function readOne(ctx: ScanContext, emitter: Emitter, abs: string): Promise<ConfigSource | undefined> {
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
  const parsed = parseJsonc(res.value);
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
  // 루트가 객체가 아니면 읽을 키가 없으므로 출처에서 제외한다.
  if (!isRecord(parsed.value)) return undefined;
  return { file: abs, display, text: res.value, value: parsed.value };
}

/**
 * dir 안의 `opencode.jsonc`와 `opencode.json`을 읽는다.
 * 둘 다 있어도 오류가 아니며, jsonc가 앞에 온다(키 합침은 jsonc 우선).
 */
export async function readConfigSources(
  ctx: ScanContext,
  emitter: Emitter,
  dirAbs: string,
): Promise<ConfigSource[]> {
  const jsonc = await readOne(ctx, emitter, join(dirAbs, 'opencode.jsonc'));
  const json = await readOne(ctx, emitter, join(dirAbs, 'opencode.json'));
  return [jsonc, json].filter((s): s is ConfigSource => s !== undefined);
}

/** 최상위 키 하나의 값과 출처 파일(jsonc 우선). 어디에도 없으면 undefined. */
export function pickKey(
  sources: ConfigSource[],
  key: string,
): { value: unknown; origin: ConfigSource } | undefined {
  for (const s of sources) {
    if (s.value[key] !== undefined) return { value: s.value[key], origin: s };
  }
  return undefined;
}
