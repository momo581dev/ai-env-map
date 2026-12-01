/**
 * Claude Code 코어 스캔(3단계).
 *
 * - 화이트리스트로만 읽는다(design.md 6절): settings.json, agents/*.md,
 *   skills/, CLAUDE.md, ~/.claude.json(투영), 프로젝트 settings·.mcp.json.
 * - 비밀값·본문·hook 명령 원문은 어디에도 저장하지 않는다.
 * - ENOENT는 오류가 아니라 "없음"으로 취급하고 나머지 항목은 계속 진행한다.
 */
import { basename, join } from 'node:path';
import type {
  Evidence,
  HookGroupNode,
  HookManager,
  InstructionNode,
  OriginBadge,
  ScopeKind,
  ToolNode,
} from '@ai-env/schema';
import type { ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { toScanErrorCode } from '../../core/errors';
import { classifyHookManager, detectOrcaHookRef } from '../../core/hooks';
import { agentNodeId, hookNodeId, orchNodeId, toolNodeId } from '../../core/ids';
import { canFollowImport } from '../../core/instruction-imports';
import { readInstruction } from '../../core/instructions';
import { buildMcpDecl } from '../../core/mcp';
import { expandTilde, tildify, toDisplay } from '../../core/paths';
import { jsoncLineOf, parseFrontmatter, parseJsonLarge, parseJsonc } from '../../core/parsers';
import { keyNames } from '../../core/redact';
import { scanSkillsDir } from '../../core/skills';
import { createEmitter, type Emitter } from '../../core/emitter';

const ADAPTER_ID = 'claude-code' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

/** ~/.claude.json 크기 상한(design.md 6절: 기본 2MB의 예외, 이 파일만 50MB). */
const CLAUDE_JSON_MAX_BYTES = 50 * 1024 * 1024;

/** 지침 import 체인의 최대 깊이(루트=0, import 5단계까지). */
const MAX_IMPORT_DEPTH = 5;

/** 본문 호출 패턴(`--agent <이름>`)으로 연결할 수 있는 대상 도구 ID. */
const INVOKE_TARGETS: ReadonlySet<string> = new Set([
  'claude-code',
  'opencode',
  'codex',
  'orca',
  'cursor',
  'gemini',
  'antigravity',
  'vscode',
  'claude-desktop',
]);

/** scanCore가 만든 항목 수. 전역 범위 ToolNode의 counts로 들어간다. */
interface CoreCounts {
  subagents: number;
  skills: number;
  mcp: number;
  hooks: number;
  instructions: number;
}

function newCounts(): CoreCounts {
  return { subagents: 0, skills: 0, mcp: 0, hooks: 0, instructions: 0 };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

function asStringArray(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.filter((x): x is string => typeof x === 'string');
  return out.length > 0 ? out : undefined;
}

function asStringList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter((x): x is string => typeof x === 'string');
}

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return isRecord(v) ? v : undefined;
}

/** 파일 텍스트에서 0-based offset의 1-based 줄 번호를 계산한다. */
function lineAt(text: string, offset: number): number {
  let line = 1;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/** 다른 스캐너(skills 등)의 출력을 이 emitter로 흡수한다(중복 병합 포함). */
function mergeInto(emitter: Emitter, out: AdapterOutput): void {
  for (const node of out.nodes) emitter.addNode(node);
  for (const edge of out.edges) emitter.addEdge(edge);
  for (const warning of out.warnings) emitter.warn(warning);
  for (const error of out.errors) emitter.error(error);
}

/** 파서 실패: ScanError(원 메시지 없음) + parse-error 경고를 함께 낸다. */
function emitParseFailure(emitter: Emitter, display: string, line?: number, column?: number): void {
  emitter.error({
    adapter: ADAPTER_ID,
    path: display,
    code: 'PARSE',
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
    reason: '설정 파일을 해석하지 못했습니다',
  });
  emitter.warn({
    kind: 'parse-error',
    severity: 'warning',
    message: `설정 파일을 해석하지 못했습니다: ${display}`,
    nodeIds: [TOOL_NODE_ID],
    evidence: [{ file: display }],
  });
}

interface JsoncFile {
  text: string;
  value: unknown;
}

/**
 * JSONC 설정 파일을 읽는다.
 * ENOENT는 undefined(없음, 오류 아님). 읽기·파싱 실패는 ScanError(·경고) 후 undefined.
 */
async function readJsoncSetting(ctx: ScanContext, emitter: Emitter, abs: string): Promise<JsoncFile | undefined> {
  const display = toDisplay(abs, ctx);
  const res = await ctx.fs.readText(abs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: display,
        code: toScanErrorCode(res.error.code),
        reason: `설정 파일을 읽지 못했습니다 (${res.error.reason})`,
      });
    }
    return undefined;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    emitParseFailure(emitter, display, parsed.error.line, parsed.error.column);
    return undefined;
  }
  return { text: res.value, value: parsed.value };
}

/** ~/.claude.json 화이트리스트 투영 결과(design.md 6절). */
export interface ClaudeJsonProjectEntry {
  mcpServers?: Record<string, unknown>;
  enabledMcpjsonServers?: string[];
  disabledMcpjsonServers?: string[];
  disabledMcpServers?: string[];
}

export interface ClaudeJsonProjection {
  mcpServers?: Record<string, unknown>;
  /** 키(경로) → 화이트리스트 키만 남긴 항목. */
  projects: Record<string, ClaudeJsonProjectEntry>;
}

/**
 * `~/.claude.json`의 파싱 결과를 화이트리스트 키로만 투영한다.
 * `mcpServers`, `projects`의 각 키(경로)에 `{mcpServers, enabledMcpjsonServers,
 * disabledMcpjsonServers, disabledMcpServers}`만 남기고 나머지는 버린다.
 */
export function projectClaudeJson(root: unknown): ClaudeJsonProjection | null {
  if (!isRecord(root)) return null;
  const out: ClaudeJsonProjection = { projects: {} };
  if (isRecord(root['mcpServers'])) out.mcpServers = root['mcpServers'];
  const projects = root['projects'];
  if (isRecord(projects)) {
    for (const [key, entryValue] of Object.entries(projects)) {
      if (!isRecord(entryValue)) continue;
      const entry: ClaudeJsonProjectEntry = {};
      if (isRecord(entryValue['mcpServers'])) entry.mcpServers = entryValue['mcpServers'];
      const enabled = asStringList(entryValue['enabledMcpjsonServers']);
      if (enabled) entry.enabledMcpjsonServers = enabled;
      const disabled = asStringList(entryValue['disabledMcpjsonServers']);
      if (disabled) entry.disabledMcpjsonServers = disabled;
      const disabledServers = asStringList(entryValue['disabledMcpServers']);
      if (disabledServers) entry.disabledMcpServers = disabledServers;
      out.projects[key] = entry;
    }
  }
  return out;
}

/**
 * `~/.claude.json`을 읽고(50MB 상한) 파싱 직후 화이트리스트로 투영한다.
 * 원본 참조는 여기에서 버린다. ENOENT는 undefined(없음).
 */
async function readClaudeJsonProjected(
  ctx: ScanContext,
  emitter: Emitter,
): Promise<ClaudeJsonProjection | undefined> {
  const abs = join(ctx.home, '.claude.json');
  const display = toDisplay(abs, ctx);
  const res = await ctx.fs.readText(abs, { maxBytes: CLAUDE_JSON_MAX_BYTES });
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: display,
        code: toScanErrorCode(res.error.code),
        reason: `설정 파일을 읽지 못했습니다 (${res.error.reason})`,
      });
    }
    return undefined;
  }
  const parsed = parseJsonLarge(res.value);
  if (!parsed.ok) {
    emitParseFailure(emitter, display);
    return undefined;
  }
  return projectClaudeJson(parsed.value) ?? undefined;
}

/**
 * 파싱된 settings(또는 settings.local)의 `hooks.<Event>[]`를
 * 이벤트×그룹 인덱스마다 HookGroupNode로 정규화한다.
 *
 * - managedBy: 그룹 안 command에 classifyHookManager를 적용해
 *   orca > kmux > usage-bar > user 우선순위. command 원문은 분류에만 쓴다.
 * - detectOrcaHookRef가 참이면 HookGroup → orch:orca `hookedBy` confirmed.
 */
async function scanHookGroups(
  ctx: ScanContext,
  emitter: Emitter,
  fileAbs: string,
  fileText: string,
  hooksValue: unknown,
  scope: ScopeKind,
  badge: OriginBadge,
  counts: CoreCounts,
): Promise<void> {
  if (!isRecord(hooksValue)) return;
  const fileDisplay = toDisplay(fileAbs, ctx);
  for (const [event, groupsValue] of Object.entries(hooksValue)) {
    if (!Array.isArray(groupsValue)) continue;
    for (let i = 0; i < groupsValue.length; i += 1) {
      const groupValue = groupsValue[i];
      if (!isRecord(groupValue)) continue;
      const matcher = asString(groupValue['matcher']);
      const handlers = Array.isArray(groupValue['hooks'])
        ? groupValue['hooks'].filter(isRecord)
        : [];

      const handlerTypes = [
        ...new Set(
          handlers
            .map((h) => asString(h['type']))
            .filter((t): t is string => t !== undefined),
        ),
      ].sort();

      // 명령 원문은 관리 주체·Orca 판별에만 쓰고 저장·로그하지 않는다.
      let hasOrca = false;
      const managers = new Set<HookManager>();
      for (const handler of handlers) {
        const command = handler['command'];
        if (typeof command !== 'string' || command === '') continue;
        if (detectOrcaHookRef(command)) hasOrca = true;
        managers.add(classifyHookManager(command));
      }
      const managedBy: HookManager = hasOrca
        ? 'orca'
        : managers.has('kmux')
          ? 'kmux'
          : managers.has('usage-bar')
            ? 'usage-bar'
            : 'user';

      const keyPath = `hooks.${event}[${i}]`;
      const line = jsoncLineOf(fileText, ['hooks', event, i]);
      const evidence: Evidence = {
        file: fileDisplay,
        keyPath,
        ...(line !== undefined ? { line } : {}),
      };

      const node: HookGroupNode = {
        id: hookNodeId(ADAPTER_ID, scope, undefined, event, i),
        kind: 'hook-group',
        name: matcher !== undefined ? `${event} · ${matcher}` : event,
        owner: ADAPTER_ID,
        event,
        ...(matcher !== undefined ? { matcher } : {}),
        managedBy,
        handlerCount: handlers.length,
        handlerTypes,
        occurrences: [
          {
            tool: ADAPTER_ID,
            scope,
            badge,
            path: { path: fileDisplay, isSymlink: false },
            evidence: [evidence],
          },
        ],
        warningIds: [],
      };
      emitter.addNode(node);
      emitter.addEdge({
        kind: 'contains',
        from: TOOL_NODE_ID,
        to: node.id,
        confidence: 'confirmed',
        evidence: [{ file: fileDisplay }],
      });
      if (hasOrca) {
        // orch:orca 노드는 7단계(Orca 흔적 추론)에서 만들어지므로,
        // 그 전에 러너 링커가 이 엣지를 from/to 존재 검사에서 떨어뜨린다.
        emitter.addEdge({
          kind: 'hookedBy',
          from: node.id,
          to: orchNodeId(),
          confidence: 'confirmed',
          evidence: [evidence],
        });
      }
      counts.hooks += 1;
    }
  }
}

/**
 * `agents/*.md`를 1단계만 스캔한다(디렉터리 symlink는 readDir이 따라간다).
 * frontmatter 메타데이터와 본문 호출 패턴(`--agent X`, `opencode run`)만 쓰고
 * 본문은 저장하지 않는다.
 */
async function scanAgentsDir(
  ctx: ScanContext,
  emitter: Emitter,
  dirAbs: string,
  scope: ScopeKind,
  badge: OriginBadge,
  counts: CoreCounts,
): Promise<void> {
  const dirStat = await ctx.fs.lstat(dirAbs);
  if (!dirStat) return; // 없으면 그냥 없음(오류 아님)
  const dirRes = await ctx.fs.readDir(dirAbs);
  if (!dirRes.ok) {
    if (dirRes.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: toDisplay(dirAbs, ctx),
        code: toScanErrorCode(dirRes.error.code),
        reason: `agents 디렉터리를 읽지 못했습니다 (${dirRes.error.reason})`,
      });
    }
    return;
  }

  for (const entry of dirRes.value) {
    if (!entry.name.endsWith('.md')) continue;
    if (!entry.isFile && !entry.isSymlink) continue;
    const fileAbs = join(dirAbs, entry.name);
    const fileDisplay = toDisplay(fileAbs, ctx);
    const res = await ctx.fs.readText(fileAbs);
    if (!res.ok) {
      if (res.error.code !== 'ENOENT') {
        emitter.error({
          adapter: ADAPTER_ID,
          path: fileDisplay,
          code: toScanErrorCode(res.error.code),
          reason: `agents 파일을 읽지 못했습니다 (${res.error.reason})`,
        });
      }
      continue;
    }
    const text = res.value;

    const fm = parseFrontmatter(text);
    if (!fm.ok) {
      emitter.error({
        adapter: ADAPTER_ID,
        path: fileDisplay,
        code: 'PARSE',
        reason: 'frontmatter를 해석하지 못했습니다',
      });
      emitter.warn({
        kind: 'parse-error',
        severity: 'warning',
        message: `frontmatter를 해석하지 못했습니다: ${fileDisplay}`,
        nodeIds: [],
        evidence: [{ file: fileDisplay }],
      });
    }
    const data = fm.ok ? fm.value.data : undefined;
    const name = asString(data?.['name']) ?? basename(entry.name, '.md');
    const description =
      typeof data?.['description'] === 'string' ? data['description'].slice(0, 500) : undefined;
    const model = asString(data?.['model']);
    const effort = asString(data?.['effort']);
    const frontmatterKeys = data ? Object.keys(data).sort() : [];

    const nodeId = agentNodeId(ADAPTER_ID, scope, undefined, name);
    const link = entry.isSymlink ? await ctx.fs.resolveLink(fileAbs) : undefined;
    emitter.addNode({
      id: nodeId,
      kind: 'subagent',
      name,
      ...(description !== undefined ? { description } : {}),
      owner: ADAPTER_ID,
      format: 'markdown',
      ...(model !== undefined ? { model } : {}),
      ...(effort !== undefined ? { effort } : {}),
      frontmatterKeys,
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope,
          badge,
          path: {
            path: fileDisplay,
            ...(link?.realPath !== undefined ? { realPath: toDisplay(link.realPath, ctx) } : {}),
            isSymlink: entry.isSymlink,
            ...(link?.isSymlink === true && link.raw !== undefined
              ? {
                  linkTarget: link.raw.startsWith('/')
                    ? tildify(link.raw, ctx.home, ctx.homeReal)
                    : link.raw,
                }
              : {}),
          },
          evidence: [{ file: fileDisplay }],
        },
      ],
      warningIds: [],
    });
    emitter.addEdge({
      kind: 'contains',
      from: TOOL_NODE_ID,
      to: nodeId,
      confidence: 'confirmed',
      evidence: [{ file: fileDisplay }],
    });
    counts.subagents += 1;

    // 본문은 저장하지 않고 메모리에서 호출 패턴만 검사한다. 같은 대상은 한 번만.
    const emitted = new Set<string>();
    for (const m of text.matchAll(/--agent\s+([A-Za-z0-9_-]+)/gu)) {
      const target = m[1] ?? '';
      if (!INVOKE_TARGETS.has(target) || emitted.has(target)) continue;
      emitted.add(target);
      emitter.addEdge({
        kind: 'invokes',
        from: nodeId,
        to: `tool:${target}`,
        confidence: 'inferred',
        evidence: [{ file: fileDisplay, line: lineAt(text, m.index ?? 0) }],
      });
    }
    for (const m of text.matchAll(/opencode\s+run/g)) {
      if (emitted.has('opencode')) break;
      emitted.add('opencode');
      emitter.addEdge({
        kind: 'invokes',
        from: nodeId,
        to: 'tool:opencode',
        confidence: 'inferred',
        evidence: [{ file: fileDisplay, line: lineAt(text, m.index ?? 0) }],
      });
    }
  }
}

/** skills 디렉터리가 존재할 때만 scanSkillsDir을 돌리고 출력을 흡수한다. */
async function scanSkillsDirIfPresent(
  ctx: ScanContext,
  emitter: Emitter,
  dirAbs: string,
  scope: ScopeKind,
  badge: OriginBadge,
  counts: CoreCounts,
): Promise<void> {
  const dirStat = await ctx.fs.lstat(dirAbs);
  if (!dirStat) return; // 없으면 그냥 없음(오류 아님)
  const out = await scanSkillsDir(ctx, dirAbs, {
    owner: ADAPTER_ID,
    ownerNodeId: TOOL_NODE_ID,
    scope,
    badge,
  });
  mergeInto(emitter, out);
  counts.skills += out.nodes.filter((n) => n.kind === 'skill').length;
}

/** import 체인 추적 상태. */
interface InstructionChainState {
  scope: ScopeKind;
  badge: OriginBadge;
  /** 읽은 파일(절대경로) → 노드. 다이아몬드 import에서 중복 읽기를 막는다. */
  done: Map<string, InstructionNode>;
  /** 읽는 중인 파일(순환 방지). */
  inProgress: Set<string>;
  counts: CoreCounts;
}

function roleForInstructionFile(fileName: string): InstructionNode['role'] {
  if (fileName === 'AGENTS.md') return 'agents-md';
  if (fileName === 'GEMINI.md') return 'gemini-md';
  return 'other';
}

/**
 * 지침 파일과 import 체인을 읽는다(최대 깊이 5, 방문 집합으로 순환 방지).
 * 루트(depth 0)에만 Tool → Instruction `contains`를 만들고,
 * 상위 → 하위 `references` confirmed(evidence file=상위)을 만든다.
 * 본문은 readInstruction이 해시·import 목록만 남긴다.
 */
async function readInstructionChain(
  ctx: ScanContext,
  emitter: Emitter,
  absPath: string,
  role: InstructionNode['role'],
  depth: number,
  state: InstructionChainState,
): Promise<InstructionNode | undefined> {
  const cached = state.done.get(absPath);
  if (cached) return cached;
  if (depth > MAX_IMPORT_DEPTH) return undefined;
  if (state.inProgress.has(absPath)) return undefined; // 순환
  state.inProgress.add(absPath);

  const res = await readInstruction(ctx, absPath, role, {
    tool: ADAPTER_ID,
    scope: state.scope,
    badge: state.badge,
  });
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: toDisplay(absPath, ctx),
        code: toScanErrorCode(res.error.code),
        reason: `지침 파일을 읽지 못했습니다 (${res.error.reason})`,
      });
    }
    state.inProgress.delete(absPath);
    return undefined;
  }
  state.inProgress.delete(absPath);
  const node = res.value;
  state.done.set(absPath, node);
  emitter.addNode(node);
  state.counts.instructions += 1;
  if (depth === 0) {
    emitter.addEdge({
      kind: 'contains',
      from: TOOL_NODE_ID,
      to: node.id,
      confidence: 'confirmed',
      evidence: [{ file: toDisplay(absPath, ctx) }],
    });
  }

  for (const imp of node.imports) {
    if (imp.resolved === undefined || imp.missing) continue;
    const childAbs = expandTilde(imp.resolved, ctx.home);
    // 리뷰 H2: import 대상은 lstat으로 정규 파일이고 확장자가 .md일 때만 따라간다.
    if (!(await canFollowImport(ctx.fs, childAbs))) continue;
    const child = await readInstructionChain(
      ctx,
      emitter,
      childAbs,
      roleForInstructionFile(basename(childAbs)),
      depth + 1,
      state,
    );
    if (!child) continue;
    emitter.addEdge({
      kind: 'references',
      from: node.id,
      to: child.id,
      confidence: 'confirmed',
      evidence: [{ file: toDisplay(absPath, ctx) }],
    });
  }
  return node;
}

/** MCP 선언 원시값에서 command를 뽑는다(문자열 또는 문자열 배열). */
function extractCommand(decl: Record<string, unknown>): string | string[] | undefined {
  const v = decl['command'];
  if (typeof v === 'string' && v !== '') return v;
  if (Array.isArray(v)) {
    const arr = v.filter((x): x is string => typeof x === 'string');
    return arr.length > 0 ? arr : undefined;
  }
  return undefined;
}

/** 전역: `~/.claude.json` 최상위 mcpServers → McpServerNode. */
async function scanClaudeJsonTopLevelMcp(
  ctx: ScanContext,
  emitter: Emitter,
  counts: CoreCounts,
): Promise<void> {
  const abs = join(ctx.home, '.claude.json');
  const projection = await readClaudeJsonProjected(ctx, emitter);
  if (!projection) return;
  const fileDisplay = toDisplay(abs, ctx);
  for (const [name, declValue] of Object.entries(projection.mcpServers ?? {})) {
    if (!isRecord(declValue)) continue;
    const node = buildMcpDecl(
      {
        owner: ADAPTER_ID,
        scope: 'global',
        badge: 'global',
        name,
        file: abs,
        keyPath: `mcpServers.${name}`,
        transportHint: asString(declValue['type']),
        command: extractCommand(declValue),
        args: asStringArray(declValue['args']),
        url: asString(declValue['url']),
        env: asRecord(declValue['env']),
        headers: asRecord(declValue['headers']),
      },
      ctx,
    );
    emitter.addNode(node);
    emitter.addEdge({
      kind: 'contains',
      from: TOOL_NODE_ID,
      to: node.id,
      confidence: 'confirmed',
      evidence: [{ file: fileDisplay }],
    });
    counts.mcp += 1;
  }
}

/**
 * 프로젝트: `~/.claude.json` 투영본의 projects 항목 + `<p>/.mcp.json`.
 * - .mcp.json 서버: badge 'project', enabled는 enabledMcpjsonServers/disabledMcpjsonServers
 *   로만 판정(불확실하면 undefined, 추측 금지).
 * - projects 항목의 mcpServers: badge 'project-local'.
 */
async function scanProjectMcp(
  ctx: ScanContext,
  emitter: Emitter,
  projectPath: string,
  counts: CoreCounts,
): Promise<void> {
  const claudeJsonAbs = join(ctx.home, '.claude.json');
  const projection = await readClaudeJsonProjected(ctx, emitter);
  const link = await ctx.fs.resolveLink(projectPath);
  const realProjectPath = link.realPath ?? projectPath;
  const projects = projection?.projects ?? {};
  const matchedKey =
    projects[realProjectPath] !== undefined
      ? realProjectPath
      : projects[projectPath] !== undefined
        ? projectPath
        : undefined;
  const entry = matchedKey !== undefined ? projects[matchedKey] : undefined;

  // `<p>/.mcp.json` — parseJsonc, line은 jsoncLineOf.
  const mcpJsonAbs = join(projectPath, '.mcp.json');
  const mcpJson = await readJsoncSetting(ctx, emitter, mcpJsonAbs);
  if (mcpJson && isRecord(mcpJson.value) && isRecord(mcpJson.value['mcpServers'])) {
    for (const [name, declValue] of Object.entries(mcpJson.value['mcpServers'])) {
      if (!isRecord(declValue)) continue;
      const enabled = mcpJsonEnabled(name, entry);
      const node = buildMcpDecl(
        {
          owner: ADAPTER_ID,
          scope: 'project',
          badge: 'project',
          name,
          file: mcpJsonAbs,
          keyPath: `mcpServers.${name}`,
          line: jsoncLineOf(mcpJson.text, ['mcpServers', name]),
          transportHint: asString(declValue['type']),
          command: extractCommand(declValue),
          args: asStringArray(declValue['args']),
          url: asString(declValue['url']),
          env: asRecord(declValue['env']),
          headers: asRecord(declValue['headers']),
          ...(enabled !== undefined ? { enabled } : {}),
        },
        ctx,
      );
      emitter.addNode(node);
      emitter.addEdge({
        kind: 'contains',
        from: TOOL_NODE_ID,
        to: node.id,
        confidence: 'confirmed',
        evidence: [{ file: toDisplay(mcpJsonAbs, ctx) }],
      });
      counts.mcp += 1;
    }
  }

  // projects["<DisplayPath>"].mcpServers — badge 'project-local'.
  if (matchedKey !== undefined && entry?.mcpServers !== undefined) {
    const keyDisplay = toDisplay(matchedKey, ctx);
    for (const [name, declValue] of Object.entries(entry.mcpServers)) {
      if (!isRecord(declValue)) continue;
      const node = buildMcpDecl(
        {
          owner: ADAPTER_ID,
          scope: 'project',
          badge: 'project-local',
          name,
          file: claudeJsonAbs,
          keyPath: `projects["${keyDisplay}"].mcpServers.${name}`,
          transportHint: asString(declValue['type']),
          command: extractCommand(declValue),
          args: asStringArray(declValue['args']),
          url: asString(declValue['url']),
          env: asRecord(declValue['env']),
          headers: asRecord(declValue['headers']),
        },
        ctx,
      );
      emitter.addNode(node);
      emitter.addEdge({
        kind: 'contains',
        from: TOOL_NODE_ID,
        to: node.id,
        confidence: 'confirmed',
        evidence: [{ file: toDisplay(claudeJsonAbs, ctx) }],
      });
      counts.mcp += 1;
    }
  }
}

/** .mcp.json 서버의 활성 여부: 명시적으로 enable/disable 목록에 없으면 undefined. */
function mcpJsonEnabled(name: string, entry: ClaudeJsonProjectEntry | undefined): boolean | undefined {
  if (!entry) return undefined;
  if (entry.enabledMcpjsonServers?.includes(name)) return true;
  if (entry.disabledMcpjsonServers?.includes(name)) return false;
  return undefined;
}

async function scanGlobal(ctx: ScanContext, emitter: Emitter, counts: CoreCounts): Promise<void> {
  // 설정 루트: 존재하는 것만 DisplayPath로 모은다.
  const roots: string[] = [];
  const dotClaudeAbs = join(ctx.home, '.claude');
  const dotClaudeStat = await ctx.fs.lstat(dotClaudeAbs);
  if (dotClaudeStat && (dotClaudeStat.isDirectory || dotClaudeStat.isSymlink)) {
    roots.push(toDisplay(dotClaudeAbs, ctx));
  }
  const claudeJsonAbs = join(ctx.home, '.claude.json');
  const claudeJsonStat = await ctx.fs.lstat(claudeJsonAbs);
  if (claudeJsonStat && (claudeJsonStat.isFile || claudeJsonStat.isSymlink)) {
    roots.push(toDisplay(claudeJsonAbs, ctx));
  }

  // settings.json — 화이트리스트 키: model, hooks, enabledPlugins(키 이름만).
  // 이 파일명 외 settings-*.json, settings.json.bak* 등은 열지 않는다.
  const settingsAbs = join(dotClaudeAbs, 'settings.json');
  let defaultModel: string | undefined;
  const settings = await readJsoncSetting(ctx, emitter, settingsAbs);
  if (settings && isRecord(settings.value)) {
    defaultModel = asString(settings.value['model']);
    // enabledPlugins는 4단계(플러그인)에서 사용한다. 여기서는 키 이름만
    // 확인하고 노드를 만들지 않는다.
    void keyNames(settings.value['enabledPlugins']);
    await scanHookGroups(ctx, emitter, settingsAbs, settings.text, settings.value['hooks'], 'global', 'global', counts);
  }

  await scanAgentsDir(ctx, emitter, join(dotClaudeAbs, 'agents'), 'global', 'global', counts);
  await scanSkillsDirIfPresent(ctx, emitter, join(dotClaudeAbs, 'skills'), 'global', 'global', counts);

  // 지침: ~/.claude/CLAUDE.md와 import 체인.
  const chain: InstructionChainState = {
    scope: 'global',
    badge: 'global',
    done: new Map(),
    inProgress: new Set(),
    counts,
  };
  await readInstructionChain(ctx, emitter, join(dotClaudeAbs, 'CLAUDE.md'), 'claude-md', 0, chain);

  await scanClaudeJsonTopLevelMcp(ctx, emitter, counts);

  // counts가 확정된 뒤 ToolNode를 내놓는다.
  const toolNode: ToolNode = {
    id: TOOL_NODE_ID,
    kind: 'tool',
    name: 'Claude Code',
    toolId: ADAPTER_ID,
    tier: 1,
    status: 'installed',
    partial: false,
    roots,
    ...(defaultModel !== undefined ? { defaultModel } : {}),
    counts: {
      subagents: counts.subagents,
      skills: counts.skills,
      mcp: counts.mcp,
      hooks: counts.hooks,
      instructions: counts.instructions,
    },
    errors: [],
    occurrences: [],
    warningIds: [],
  };
  emitter.addNode(toolNode);
}

async function scanProject(
  ctx: ScanContext,
  emitter: Emitter,
  projectPath: string,
  counts: CoreCounts,
): Promise<void> {
  // 프로젝트 범위에서는 ToolNode를 새로 만들지 않는다(전역에서 만들고 같은
  // id 노드는 emitter가 병합한다).
  const dotClaudeAbs = join(projectPath, '.claude');

  const settingsAbs = join(dotClaudeAbs, 'settings.json');
  const settings = await readJsoncSetting(ctx, emitter, settingsAbs);
  if (settings && isRecord(settings.value)) {
    await scanHookGroups(ctx, emitter, settingsAbs, settings.text, settings.value['hooks'], 'project', 'project', counts);
  }
  // settings.local.json만 'project-local' 배지다.
  const localSettingsAbs = join(dotClaudeAbs, 'settings.local.json');
  const localSettings = await readJsoncSetting(ctx, emitter, localSettingsAbs);
  if (localSettings && isRecord(localSettings.value)) {
    await scanHookGroups(ctx, emitter, localSettingsAbs, localSettings.text, localSettings.value['hooks'], 'project', 'project-local', counts);
  }

  await scanAgentsDir(ctx, emitter, join(dotClaudeAbs, 'agents'), 'project', 'project', counts);
  await scanSkillsDirIfPresent(ctx, emitter, join(dotClaudeAbs, 'skills'), 'project', 'project', counts);

  // 지침: <p>/CLAUDE.md와 <p>/.claude/CLAUDE.md (같은 import 규칙).
  const chain: InstructionChainState = {
    scope: 'project',
    badge: 'project',
    done: new Map(),
    inProgress: new Set(),
    counts,
  };
  await readInstructionChain(ctx, emitter, join(projectPath, 'CLAUDE.md'), 'claude-md', 0, chain);
  await readInstructionChain(ctx, emitter, join(dotClaudeAbs, 'CLAUDE.md'), 'claude-md', 0, chain);

  await scanProjectMcp(ctx, emitter, projectPath, counts);
}

/**
 * Claude Code 코어 스캔.
 * - global: ToolNode + settings.json(hooks·model) + agents + skills +
 *   지침(import 체인) + ~/.claude.json 최상위 mcpServers.
 * - project: 프로젝트 settings(hooks)·agents·skills·지침·.mcp.json +
 *   ~/.claude.json projects 항목 mcpServers(project-local).
 */
export async function scanCore(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
  const emitter = createEmitter();
  const counts = newCounts();
  if (scope.kind === 'global') {
    await scanGlobal(ctx, emitter, counts);
  } else {
    await scanProject(ctx, emitter, scope.projectPath, counts);
  }
  return emitter.output();
}
