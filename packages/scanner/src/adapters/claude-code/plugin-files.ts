/**
 * 플러그인 구성요소용 JSONC 파일 읽기(150줄 규칙 분리).
 * ENOENT는 undefined(정상), 읽기·파싱 실패는 ScanError + parse-error 경고.
 */
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { parseJsonc } from '../../core/parsers';
import { toDisplay } from '../../core/paths';

const ADAPTER_ID = 'claude-code';

/** 원문 텍스트(줄 번호 계산용)와 파싱 값을 함께 갖는다. */
export interface JsoncFile {
  text: string;
  value: unknown;
}

export async function readJsoncFile(ctx: ScanContext, emitter: Emitter, pluginNodeId: string, fileAbs: string): Promise<JsoncFile | undefined> {
  const display = toDisplay(fileAbs, ctx);
  const res = await ctx.fs.readText(fileAbs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: `설정 파일을 읽지 못했습니다 (${res.error.reason})` });
    }
    return undefined;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    emitter.error({ adapter: ADAPTER_ID, path: display, code: 'PARSE', ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}), ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}), reason: '설정 파일을 해석하지 못했습니다' });
    emitter.warn({ kind: 'parse-error', severity: 'warning', message: `설정 파일을 해석하지 못했습니다: ${display}`, nodeIds: [pluginNodeId], evidence: [{ file: display }] });
    return undefined;
  }
  return { text: res.value, value: parsed.value };
}
