/**
 * Codex 서브에이전트(6단계): `~/.codex/agents/`는 2단계 고정(`<카테고리>/<파일>.toml`),
 * 루트 바로 아래 `*.toml`도 허용(category undefined). symlink toml도 읽는다(대상이
 * 파일일 때만, 깨진 링크는 broken-symlink 경고). `developer_instructions` 본문은
 * 저장하지 않고, 메모리에서 호출 패턴만 검사해 invokes inferred 엣지를 만든다
 * (3단계 claude-code와 같은 규칙). 에이전트 단위 `[mcp_servers.*]`는
 * via=에이전트 이름, agent → mcp `contains`.
 */
import { basename, join } from 'node:path';
import type { OriginBadge, ScopeKind, ToolId } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { agentNodeId, orchNodeId, toolNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';
import { parseToml } from '../../core/parsers';
import { buildCodexMcp } from './mcp';

const ADAPTER_ID = 'codex' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);
/** 본문 호출 패턴으로 연결할 수 있는 대상 도구 ID(3단계 claude-code와 동일). */
const INVOKE_TARGETS: ReadonlySet<string> = new Set(['claude-code', 'opencode', 'codex', 'orca', 'cursor', 'gemini', 'antigravity', 'vscode', 'claude-desktop']);

/** scanCodexAgents가 채우는 부분 counts. */
export interface AgentCounts { subagents: number; mcp: number }

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const asString = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** 파일 텍스트에서 0-based offset의 1-based 줄 번호를 계산한다. */
function lineAt(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < Math.min(offset, text.length); i += 1) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

/** 본문 호출 패턴 → invokes inferred 엣지. orca는 orch:orca로 연결한다(리뷰 M5). */
function addInvokes(emitter: Emitter, nodeId: string, display: string, text: string): void {
  const emitted = new Set<string>();
  for (const m of text.matchAll(/--agent\s+([A-Za-z0-9_-]+)/gu)) {
    const target = m[1] ?? '';
    if (!INVOKE_TARGETS.has(target) || emitted.has(target)) continue;
    emitted.add(target);
    emitter.addEdge({ kind: 'invokes', from: nodeId, to: target === 'orca' ? orchNodeId() : `tool:${target}`, confidence: 'inferred', evidence: [{ file: display, line: lineAt(text, m.index ?? 0) }] });
  }
  for (const m of text.matchAll(/opencode\s+run/g)) {
    if (emitted.has('opencode')) break;
    emitted.add('opencode');
    emitter.addEdge({ kind: 'invokes', from: nodeId, to: 'tool:opencode', confidence: 'inferred', evidence: [{ file: display, line: lineAt(text, m.index ?? 0) }] });
  }
}

/** 한 에이전트 toml 파일을 SubagentNode로 정규화한다. 본문은 저장하지 않는다. */
async function scanAgentFile(
  ctx: ScanContext, emitter: Emitter, fileAbs: string, isSymlink: boolean, category: string | undefined,
  scope: ScopeKind, badge: OriginBadge, counts: AgentCounts,
): Promise<void> {
  const display = toDisplay(fileAbs, ctx);
  // symlink는 대상이 정규 파일일 때만 읽는다. 깨진·순환 링크는 경고만 남긴다.
  const link = isSymlink ? await ctx.fs.resolveLink(fileAbs) : undefined;
  if (link && (link.broken || link.loop)) {
    emitter.warn({ kind: 'broken-symlink', severity: 'warning', message: link.loop ? `symlink 루프: ${display}` : `끊어진 symlink: ${display}`, nodeIds: [], evidence: [{ file: display }] });
    return;
  }
  if (link?.realPath !== undefined && !(await ctx.fs.lstat(link.realPath))?.isFile) return;
  const realDisplay = link?.realPath !== undefined ? toDisplay(link.realPath, ctx) : undefined;
  const res = await ctx.fs.readText(fileAbs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: '에이전트 파일을 읽지 못했습니다' });
    return;
  }
  const text = res.value;
  const parsed = parseToml(text);
  if (!parsed.ok) {
    const detail = { ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}), ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}) };
    emitter.error({ adapter: ADAPTER_ID, path: display, code: 'PARSE', ...detail, reason: '에이전트 파일을 해석하지 못했습니다' });
    emitter.warn({ kind: 'parse-error', severity: 'warning', message: `에이전트 파일을 해석하지 못했습니다: ${display}`, nodeIds: [], evidence: [{ file: display }] });
    return;
  }
  if (!isRecord(parsed.value)) return;
  const data = parsed.value;
  const name = asString(data['name']) ?? basename(fileAbs, '.toml');
  const description = asString(data['description'])?.slice(0, 500);
  const model = asString(data['model']);
  const effort = asString(data['model_reasoning_effort']);
  const sandboxMode = asString(data['sandbox_mode']);

  const nodeId = agentNodeId(ADAPTER_ID, scope, undefined, name);
  emitter.addNode({
    id: nodeId,
    kind: 'subagent',
    name,
    ...(description !== undefined ? { description } : {}),
    owner: ADAPTER_ID,
    format: 'toml',
    ...(model !== undefined ? { model } : {}),
    ...(effort !== undefined ? { effort } : {}),
    ...(sandboxMode !== undefined ? { sandboxMode } : {}),
    ...(category !== undefined ? { category } : {}),
    // 키 이름만 남긴다. developer_instructions 값은 저장하지 않는다(design.md 6절).
    frontmatterKeys: Object.keys(data).sort(),
    occurrences: [{ tool: ADAPTER_ID, scope, badge, path: { path: display, isSymlink: isSymlink && link?.isSymlink === true, ...(realDisplay !== undefined ? { realPath: realDisplay } : {}), ...(link?.isSymlink === true && link.raw !== undefined ? { linkTarget: link.raw.startsWith('/') ? toDisplay(link.raw, ctx) : link.raw } : {}) }, evidence: [{ file: display }] }],
    warningIds: [],
  });
  emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: nodeId, confidence: 'confirmed', evidence: [{ file: display }] });
  counts.subagents += 1;
  // 본문은 저장하지 않고 메모리에서 호출 패턴만 검사한다.
  addInvokes(emitter, nodeId, display, text);

  // 에이전트 단위 MCP: via=에이전트 이름, agent → mcp `contains`.
  if (data['mcp_servers'] !== undefined) {
    counts.mcp += buildCodexMcp(ctx, emitter, { value: data['mcp_servers'], text, file: fileAbs, display }, { owner: ADAPTER_ID, scope, badge, via: name, fromNodeId: nodeId });
  }
}

/** agents 디렉터리를 스캔한다. 루트 *.toml → 카테고리 순서(이름 정렬)로. */
export async function scanCodexAgents(
  ctx: ScanContext,
  emitter: Emitter,
  agentsDir: string,
  scope: ScopeKind,
  badge: OriginBadge,
  counts: AgentCounts,
): Promise<void> {
  const dirRes = await ctx.fs.readDir(agentsDir);
  if (!dirRes.ok) {
    if (dirRes.error.code !== 'ENOENT') emitter.error({ adapter: ADAPTER_ID, path: toDisplay(agentsDir, ctx), code: toScanErrorCode(dirRes.error.code), reason: 'agents 디렉터리를 읽지 못했습니다' });
    return;
  }
  const tomls = (entries: { name: string; isFile: boolean; isSymlink: boolean }[]) =>
    entries.filter((e) => (e.isFile || e.isSymlink) && e.name.endsWith('.toml')).map((e) => e.name).sort();
  for (const name of tomls(dirRes.value)) {
    await scanAgentFile(ctx, emitter, join(agentsDir, name), dirRes.value.find((e) => e.name === name)?.isSymlink === true, undefined, scope, badge, counts);
  }
  for (const category of dirRes.value.filter((e) => e.isDirectory).map((e) => e.name).sort()) {
    const catDir = join(agentsDir, category);
    const catRes = await ctx.fs.readDir(catDir);
    if (!catRes.ok) {
      if (catRes.error.code !== 'ENOENT') emitter.error({ adapter: ADAPTER_ID, path: toDisplay(catDir, ctx), code: toScanErrorCode(catRes.error.code), reason: '카테고리 디렉터리를 읽지 못했습니다' });
      continue;
    }
    for (const name of tomls(catRes.value)) {
      await scanAgentFile(ctx, emitter, join(catDir, name), catRes.value.find((e) => e.name === name)?.isSymlink === true, category, scope, badge, counts);
    }
  }
}
