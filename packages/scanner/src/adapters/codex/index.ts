/**
 * Codex CLI 어댑터 조합(Tier 1, TOML).
 * - detect: `<home>/.codex/` 디렉터리가 있으면 installed. project는 `<p>/AGENTS.md`만
 *   (badge project, 프로젝트 .codex/config.toml은 I2 미확인이라 다루지 않는다).
 * - global: config.toml 화이트리스트 키 + agents·skills·plugins·hooks·AGENTS.md.
 *   notify에 `.orca/agent-hooks` 흔적 → tool:codex → orch:orca hookedBy confirmed.
 * - hooks.json 파싱은 150줄 제한 때문에 이 파일에 둔다(명령 원문 저장 금지).
 */
import { join } from 'node:path';
import type { HookGroupNode, HookManager, OriginBadge, ScopeKind, ToolNode } from '@ai-env/schema';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter, type Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { classifyHookManager } from '../../core/hooks';
import { hookNodeId, orchNodeId, toolNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';
import { parseJsonc } from '../../core/parsers';
import { featuresOf, notifyHasOrca, readCodexConfig, stringKey } from './config';
import { scanCodexAgents } from './agents';
import { buildCodexMcp } from './mcp';
import { scanCodexAgentsMd, scanCodexPlugins, scanCodexSkills } from './extras';

const ADAPTER_ID = 'codex' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);
/** ToolNode counts 대상 섹션. */
type Counts = { subagents: number; skills: number; mcp: number; plugins: number; instructions: number; hooks: number };
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const asString = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** hooks.json의 `hooks.<Event>[]` → HookGroupNode. 비어 있으면 노드 없음. */
async function scanCodexHooks(ctx: ScanContext, emitter: Emitter, hooksFile: string, scope: ScopeKind, badge: OriginBadge): Promise<number> {
  const display = toDisplay(hooksFile, ctx);
  const res = await ctx.fs.readText(hooksFile);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: 'hooks.json을 읽지 못했습니다' });
    return 0;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    const detail = { ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}), ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}) };
    emitter.error({ adapter: ADAPTER_ID, path: display, code: 'PARSE', ...detail, reason: 'hooks.json을 해석하지 못했습니다' });
    emitter.warn({ kind: 'parse-error', severity: 'warning', message: `hooks.json을 해석하지 못했습니다: ${display}`, nodeIds: [TOOL_NODE_ID], evidence: [{ file: display }] });
    return 0;
  }
  const hooks = isRecord(parsed.value) ? parsed.value['hooks'] : undefined;
  if (!isRecord(hooks)) return 0;
  let count = 0;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    for (let i = 0; i < groups.length; i += 1) {
      const group = groups[i];
      if (!isRecord(group)) continue;
      const matcher = asString(group['matcher']);
      const handlers = Array.isArray(group['hooks']) ? group['hooks'].filter(isRecord) : [];
      const handlerTypes = [...new Set(handlers.map((h) => asString(h['type'])).filter((t): t is string => t !== undefined))].sort();
      // 명령 원문은 관리 주체 판별에만 쓰고 저장·로그하지 않는다(design.md 5절).
      const commands = handlers.map((h) => h['command']).filter((c): c is string => typeof c === 'string' && c !== '');
      const managers = commands.map((c) => classifyHookManager(c));
      const rank: readonly HookManager[] = ['orca', 'kmux', 'usage-bar'];
      const managedBy = rank.find((m) => managers.includes(m)) ?? 'user';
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
        occurrences: [{ tool: ADAPTER_ID, scope, badge, path: { path: display, isSymlink: false }, evidence: [{ file: display }] }],
        warningIds: [],
      };
      emitter.addNode(node);
      emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: node.id, confidence: 'confirmed', evidence: [{ file: display }] });
      count += 1;
    }
  }
  return count;
}

/** 전역 스캔: config 키 8개(화이트리스트) + agents·skills·plugins·hooks·AGENTS.md. */
async function scanGlobal(ctx: ScanContext, emitter: Emitter, root: string, counts: Counts): Promise<void> {
  const cfg = await readCodexConfig(ctx, emitter);
  const model = cfg !== undefined ? stringKey(cfg.value, 'model') : undefined;
  const features = cfg !== undefined ? featuresOf(cfg.value) : undefined;
  if (cfg !== undefined) {
    if (cfg.value['mcp_servers'] !== undefined) {
      counts.mcp += buildCodexMcp(ctx, emitter, { value: cfg.value['mcp_servers'], text: cfg.text, file: cfg.file, display: cfg.display }, { owner: ADAPTER_ID, scope: 'global', badge: 'global', fromNodeId: TOOL_NODE_ID });
    }
    counts.plugins += await scanCodexPlugins(ctx, emitter, cfg, 'global', 'global');
    if (notifyHasOrca(cfg.value)) {
      // notify 값 자체는 저장하지 않고 Orca 흔적 존재만 근거로 남긴다.
      emitter.addEdge({ kind: 'hookedBy', from: TOOL_NODE_ID, to: orchNodeId(), confidence: 'confirmed', evidence: [{ file: cfg.display, keyPath: 'notify' }] });
    }
  }
  await scanCodexAgents(ctx, emitter, join(root, 'agents'), 'global', 'global', counts);
  counts.skills += await scanCodexSkills(ctx, emitter, join(root, 'skills'), 'global', 'global');
  counts.hooks += await scanCodexHooks(ctx, emitter, join(root, 'hooks.json'), 'global', 'global');
  counts.instructions += await scanCodexAgentsMd(ctx, emitter, join(root, 'AGENTS.md'), 'global', 'global');
  const rootDisplay = toDisplay(root, ctx);
  const toolNode: ToolNode = {
    id: TOOL_NODE_ID,
    kind: 'tool',
    name: 'Codex CLI',
    toolId: ADAPTER_ID,
    tier: 1,
    status: 'installed',
    partial: false,
    roots: [rootDisplay],
    ...(model !== undefined ? { defaultModel: model } : {}),
    ...(features !== undefined ? { features } : {}),
    counts,
    errors: [],
    occurrences: [{ tool: ADAPTER_ID, scope: 'global', badge: 'global', path: { path: rootDisplay, isSymlink: false }, evidence: cfg !== undefined ? [{ file: cfg.display }] : [] }],
    warningIds: [],
  };
  emitter.addNode(toolNode);
}

/** 프로젝트 스캔: `<p>/AGENTS.md`만(badge project). */
async function scanProject(ctx: ScanContext, emitter: Emitter, projectPath: string): Promise<void> {
  const agentsAbs = join(projectPath, 'AGENTS.md');
  const stat = await ctx.fs.lstat(agentsAbs);
  if (!stat || (!stat.isFile && !stat.isSymlink)) return;
  await scanCodexAgentsMd(ctx, emitter, agentsAbs, 'project', 'project');
}

export const codexAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 1,
  displayName: 'Codex CLI',
  supportsProjectScope: true,

  /** `<home>/.codex/` 디렉터리(또는 symlink)가 있으면 설치됨. */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = join(ctx.home, '.codex');
    const stat = await ctx.fs.lstat(root);
    return stat && (stat.isDirectory || stat.isSymlink) ? { installed: true, roots: [root] } : { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    const emitter = createEmitter();
    const counts: Counts = { subagents: 0, skills: 0, mcp: 0, plugins: 0, instructions: 0, hooks: 0 };
    await (scope.kind === 'global' ? scanGlobal(ctx, emitter, join(ctx.home, '.codex'), counts) : scanProject(ctx, emitter, scope.projectPath));
    return emitter.output();
  },
};
