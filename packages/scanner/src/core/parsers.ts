/**
 * 설정 파일 파서(design.md 6절: 파서 오류는 `{code:'PARSE', line?, column?}`만
 * 남기고 원 메시지·원문 조각은 버린다). console 출력도 하지 않는다.
 */
import { findNodeAtLocation, parse as jsoncParse, parseTree, type JSONPath, type ParseError } from 'jsonc-parser';
import { parse as tomlParse } from 'smol-toml';
import { parse as yamlParse } from 'yaml';

export type ParseRes<T> = { ok: true; value: T } | { ok: false; error: { code: 'PARSE'; line?: number; column?: number } };

/** 문자열 앞의 BOM을 제거한다. */
function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

/** 0-based offset을 1-based line/column으로 바꾼다. */
function lineColOf(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: end - lineStart + 1 };
}

/**
 * JSONC 파싱. 주석·후행 쉼표를 허용하고, BOM을 제거한다.
 * 공백뿐이거나 빈 문자열이면 `{ok:true, value:undefined}`다.
 */
export function parseJsonc(text: string): ParseRes<unknown> {
  const body = stripBom(text);
  if (body.trim().length === 0) return { ok: true, value: undefined };
  const errors: ParseError[] = [];
  const value: unknown = jsoncParse(body, errors, { allowTrailingComma: true });
  const first = errors[0];
  if (first) {
    const { line, column } = lineColOf(body, first.offset);
    return { ok: false, error: { code: 'PARSE', line, column } };
  }
  return { ok: true, value };
}

/**
 * JSONC 텍스트에서 keyPath가 가리키는 노드의 1-based 줄 번호를 찾는다.
 * 트리나 노드가 없으면 undefined.
 */
export function jsoncLineOf(text: string, keyPath: JSONPath): number | undefined {
  const body = stripBom(text);
  const errors: ParseError[] = [];
  const tree = parseTree(body, errors);
  if (!tree) return undefined;
  const node = findNodeAtLocation(tree, keyPath);
  if (!node) return undefined;
  return lineColOf(body, node.offset).line;
}

/** 대용량 JSON 파싱. JSON.parse를 쓰며 오류에 line/column을 붙이지 않는다. */
export function parseJsonLarge(text: string): ParseRes<unknown> {
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: { code: 'PARSE' } };
  }
}

/** TOML 파싱(smol-toml). 오류 객체에 line/column이 있으면 숫자만 복사한다. */
export function parseToml(text: string): ParseRes<unknown> {
  try {
    return { ok: true, value: tomlParse(text) };
  } catch (e) {
    const err = e as { line?: unknown; column?: unknown } | null | undefined;
    const error: { code: 'PARSE'; line?: number; column?: number } = { code: 'PARSE' };
    if (err && typeof err.line === 'number') error.line = err.line;
    if (err && typeof err.column === 'number') error.column = err.column;
    return { ok: false, error };
  }
}

/**
 * 마크다운 frontmatter 파싱. 본문은 반환하지 않는다(design.md 6절 본문 비저장).
 *
 * - 첫 줄이 `---`이고 닫는 `---` 줄이 있으면 그 사이를 yaml로 파싱한다.
 * - frontmatter가 없거나 닫는 구분자가 없으면 `{data: undefined}`다.
 * - 파싱 결과가 평범한 객체가 아니면(배열·스칼라·null) data는 undefined다.
 */
export function parseFrontmatter(text: string): ParseRes<{ data: Record<string, unknown> | undefined }> {
  const lines = stripBom(text).split(/\r?\n/);
  if (lines[0] !== '---') return { ok: true, value: { data: undefined } };
  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') {
      end = i;
      break;
    }
  }
  if (end === -1) return { ok: true, value: { data: undefined } };
  const fmText = lines.slice(1, end).join('\n');
  try {
    const parsed: unknown = yamlParse(fmText);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: { data: parsed as Record<string, unknown> } };
    }
    return { ok: true, value: { data: undefined } };
  } catch {
    return { ok: false, error: { code: 'PARSE' } };
  }
}
