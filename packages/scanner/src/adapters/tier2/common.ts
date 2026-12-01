/**
 * Tier 2 어댑터 공통 헬퍼(7단계).
 *
 * - scanMcpJsonFile: MCP 선언 JSONC 파일 하나 → mcpdecl 노드 + contains
 *   엣지. ENOENT·빈 파일은 "설정 없음"(오류 아님), 읽기 실패(기타)는
 *   ScanError, 파싱 실패는 ScanError(PARSE) + parse-error 경고.
 * - countSkills: SKILL.md가 있는 1단계 하위 디렉터리 수(노드 없음).
 * - tier2ToolNode: Tier 2 도구의 기본 ToolNode(installed).
 * 항목은 `{type?, command?, args?, url?, env?, headers?, disabled?}`만
 * 화이트리스트로 뽑아 buildMcpDecl로 정규화한다(본문·비밀값 비저장).
 */
import { join } from 'node:path';
import type { Evidence, ToolId, ToolNode } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toolNodeId } from '../../core/ids';
import { buildMcpDecl } from '../../core/mcp';
import { toDisplay } from '../../core/paths';
import { jsoncLineOf, parseJsonc } from '../../core/parsers';

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** scanMcpJsonFile 옵션. */
export interface ScanMcpFileOptions {
  /** MCP 소유 도구(ScanError·occurrence에 쓰인다). */
  owner: ToolId;
  /** 읽을 설정 파일(절대경로). 파일명을 명시해서만 연다. */
  file: string;
  /** MCP 항목 루트 키(VS Code만 `servers`, 나머지는 `mcpServers`). */
  rootKey: 'mcpServers' | 'servers';
  /** 파서. v1은 jsonc만(일반 JSON도 jsonc 파서가 읽는다). */
  format?: 'jsonc';
}

/** 원시 선언 객체에서 화이트리스트 키만 buildMcpDecl 입력으로 뽑는다. */
function toRawDecl(o: ScanMcpFileOptions, name: string, decl: Record<string, unknown>, line: number | undefined) {
  const command = typeof decl.command === 'string' || (Array.isArray(decl.command) && decl.command.every((a) => typeof a === 'string'))
    ? (decl.command as string | string[])
    : undefined;
  return {
    owner: o.owner,
    scope: 'global' as const,
    badge: 'global' as const,
    name,
    file: o.file,
    keyPath: `${o.rootKey}.${name}`,
    ...(line !== undefined ? { line } : {}),
    ...(command !== undefined ? { command } : {}),
    ...(Array.isArray(decl.args) ? { args: decl.args.filter((a): a is string => typeof a === 'string') } : {}),
    ...(typeof decl.url === 'string' ? { url: decl.url } : {}),
    ...(isRecord(decl.env) ? { env: decl.env } : {}),
    ...(isRecord(decl.headers) ? { headers: decl.headers } : {}),
    ...(typeof decl.type === 'string' ? { transportHint: decl.type } : {}),
    enabled: decl.disabled === true ? false : undefined,
  };
}

/**
 * MCP 선언 파일 하나를 스캔해 노드·엣지를 쌓고 만든 개수를 돌려준다.
 * 빈 파일·공백은 설정 없음(0, 오류 아님)이다.
 */
export async function scanMcpJsonFile(ctx: ScanContext, emitter: Emitter, o: ScanMcpFileOptions): Promise<number> {
  const display = toDisplay(o.file, ctx);
  const res = await ctx.fs.readText(o.file);
  if (!res.ok) {
    // ENOENT는 설정 없음(정상), 그 외 읽기 실패만 ScanError로 남긴다.
    if (res.error.code !== 'ENOENT') {
      emitter.error({ adapter: o.owner, path: display, code: toScanErrorCode(res.error.code), reason: '설정 파일을 읽지 못했습니다' });
    }
    return 0;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    const { line, column } = parsed.error;
    emitter.error({ adapter: o.owner, path: display, code: 'PARSE', ...(line !== undefined ? { line } : {}), ...(column !== undefined ? { column } : {}), reason: '설정 파일을 해석하지 못했습니다' });
    emitter.warn({
      kind: 'parse-error',
      severity: 'warning',
      message: `설정 파일을 해석하지 못했습니다: ${display}`,
      nodeIds: [toolNodeId(o.owner)],
      evidence: [{ file: display, ...(line !== undefined ? { line } : {}) }],
    });
    return 0;
  }
  // 빈 파일·공백은 설정 없음. 루트나 rootKey가 객체가 아니면 항목이 없다.
  if (!isRecord(parsed.value)) return 0;
  const map = parsed.value[o.rootKey];
  if (!isRecord(map)) return 0;

  let count = 0;
  for (const [name, decl] of Object.entries(map)) {
    if (!isRecord(decl)) continue;
    const line = jsoncLineOf(res.value, [o.rootKey, name]);
    const node = buildMcpDecl(toRawDecl(o, name, decl, line), ctx);
    const evidence: Evidence = { file: display, ...(line !== undefined ? { line } : {}), keyPath: `${o.rootKey}.${name}` };
    emitter.addNode(node);
    emitter.addEdge({ kind: 'contains', from: toolNodeId(o.owner), to: node.id, confidence: 'confirmed', evidence: [evidence] });
    count++;
  }
  return count;
}

/** `dirAbs`의 1단계 하위 디렉터리 중 SKILL.md가 있는 것의 개수(노드 없음). */
export async function countSkills(ctx: ScanContext, dirAbs: string): Promise<number> {
  const res = await ctx.fs.readDir(dirAbs);
  if (!res.ok) return 0;
  let count = 0;
  for (const entry of res.value) {
    if (!entry.isDirectory && !entry.isSymlink) continue;
    const stat = await ctx.fs.lstat(join(dirAbs, entry.name, 'SKILL.md'));
    if (stat && (stat.isFile || stat.isSymlink)) count++;
  }
  return count;
}

/** Tier 2 ToolNode 생성 옵션. */
export interface Tier2ToolNodeOptions {
  owner: ToolId;
  displayName: string;
  /** 스캔한 설정 루트(절대경로). */
  rootAbs: string;
  counts: { mcp: number; instructions: number; skills: number };
}

/** Tier 2 도구의 기본 ToolNode(installed, 전역 하나). */
export function tier2ToolNode(ctx: ScanContext, o: Tier2ToolNodeOptions): ToolNode {
  const rootDisplay = toDisplay(o.rootAbs, ctx);
  return {
    id: toolNodeId(o.owner),
    kind: 'tool',
    name: o.displayName,
    toolId: o.owner,
    tier: 2,
    status: 'installed',
    partial: false,
    roots: [rootDisplay],
    counts: o.counts,
    errors: [],
    occurrences: [
      { tool: o.owner, scope: 'global', badge: 'global', path: { path: rootDisplay, isSymlink: false }, evidence: [{ file: rootDisplay }] },
    ],
    warningIds: [],
  };
}
