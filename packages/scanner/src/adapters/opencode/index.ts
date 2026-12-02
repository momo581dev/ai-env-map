/**
 * opencode 어댑터(Tier 1, JSONC).
 *
 * - detect: `<home>/.config/opencode/` 디렉터리가 있으면 installed.
 * - global: opencode.jsonc·opencode.json(jsonc 우선 합침, 둘 다 있으면 근거
 *   note에 '두 설정 파일이 함께 있음' 기록 — I1) + skills·plugins.
 * - project: `<p>/opencode.jsonc`·`<p>/opencode.json`(같은 키 규칙, badge
 *   project) + `<p>/AGENTS.md`(tool → instruction `contains`) +
 *   `<p>/.opencode/` 플러그인 디렉터리.
 * - 읽는 키는 화이트리스트: model, small_model, provider, instructions, mcp, plugin.
 */
import { join } from 'node:path';
import type { Evidence, ToolNode } from '@ai-env/schema';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter, type Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toolNodeId } from '../../core/ids';
import { readInstruction } from '../../core/instructions';
import { toDisplay } from '../../core/paths';
import { pickKey, readConfigSources } from './config';
import { scanOpencodeInstructions, scanOpencodeSkills } from './extras';
import { buildMcpDecls } from './mcp';
import { buildProviders } from './models';
import { scanOpencodePlugins } from './plugins';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** ToolNode counts 대상 섹션. */
type Counts = { models: number; mcp: number; skills: number; plugins: number; instructions: number };

function newCounts(): Counts {
  return { models: 0, mcp: 0, skills: 0, plugins: 0, instructions: 0 };
}

/** 전역 스캔: 설정 키 6개 + skills + plugins → ToolNode까지 내놓는다. */
async function scanGlobal(ctx: ScanContext, emitter: Emitter, cfgDir: string, counts: Counts): Promise<void> {
  const sources = await readConfigSources(ctx, emitter, cfgDir);
  const provider = pickKey(sources, 'provider');
  const mcp = pickKey(sources, 'mcp');
  const instructions = pickKey(sources, 'instructions');

  if (provider) counts.models += buildProviders(ctx, emitter, provider.value, provider.origin, 'global', 'global');
  if (mcp) counts.mcp += buildMcpDecls(ctx, emitter, mcp.value, mcp.origin, 'global', 'global');
  if (instructions) {
    counts.instructions += await scanOpencodeInstructions(ctx, emitter, instructions.value, instructions.origin, 'global', 'global');
  }
  counts.skills += await scanOpencodeSkills(ctx, emitter, join(cfgDir, 'skills'), 'global', 'global');
  counts.plugins += await scanOpencodePlugins(ctx, emitter, cfgDir, 'global', 'global', pickKey(sources, 'plugin'));

  // 두 설정 파일이 함께 있으면 근거 note로 기록한다(I1: jsonc 우선은 미확인).
  const rootDisplay = toDisplay(cfgDir, ctx);
  const evidence: Evidence[] = sources.map((s) => ({
    file: s.display,
    ...(sources.length > 1 ? { note: '두 설정 파일이 함께 있음' } : {}),
  }));
  const defaultModel = asString(pickKey(sources, 'model')?.value);
  const smallModel = asString(pickKey(sources, 'small_model')?.value);

  const toolNode: ToolNode = {
    id: TOOL_NODE_ID,
    kind: 'tool',
    name: 'opencode',
    toolId: ADAPTER_ID,
    tier: 1,
    status: 'installed',
    partial: false,
    roots: [rootDisplay],
    ...(defaultModel !== undefined ? { defaultModel } : {}),
    ...(smallModel !== undefined ? { smallModel } : {}),
    counts,
    errors: [],
    occurrences: [
      { tool: ADAPTER_ID, scope: 'global', badge: 'global', path: { path: rootDisplay, isSymlink: false }, evidence },
    ],
    warningIds: [],
  };
  emitter.addNode(toolNode);
}

/** 프로젝트 스캔: 프로젝트 설정(같은 키 규칙, badge project) + AGENTS.md. */
async function scanProject(ctx: ScanContext, emitter: Emitter, projectPath: string): Promise<void> {
  const sources = await readConfigSources(ctx, emitter, projectPath);
  const provider = pickKey(sources, 'provider');
  if (provider) buildProviders(ctx, emitter, provider.value, provider.origin, 'project', 'project');
  const mcp = pickKey(sources, 'mcp');
  if (mcp) buildMcpDecls(ctx, emitter, mcp.value, mcp.origin, 'project', 'project');
  const instructions = pickKey(sources, 'instructions');
  if (instructions) {
    await scanOpencodeInstructions(ctx, emitter, instructions.value, instructions.origin, 'project', 'project');
  }
  // <p>/.opencode/의 플러그인 디렉터리와 설정 plugin 배열(출처 배지 project).
  await scanOpencodePlugins(ctx, emitter, join(projectPath, '.opencode'), 'project', 'project', pickKey(sources, 'plugin'));

  // <p>/AGENTS.md — tool → instruction `contains`.
  const agentsAbs = join(projectPath, 'AGENTS.md');
  const stat = await ctx.fs.lstat(agentsAbs);
  if (!stat || (!stat.isFile && !stat.isSymlink)) return;
  const res = await readInstruction(ctx, agentsAbs, 'agents-md', { tool: ADAPTER_ID, scope: 'project', badge: 'project' });
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      emitter.error({
        adapter: ADAPTER_ID,
        path: toDisplay(agentsAbs, ctx),
        code: toScanErrorCode(res.error.code),
        reason: '지침 파일을 읽지 못했습니다',
      });
    }
    return;
  }
  emitter.addNode(res.value);
  emitter.addEdge({
    kind: 'contains',
    from: TOOL_NODE_ID,
    to: res.value.id,
    confidence: 'confirmed',
    evidence: [{ file: toDisplay(agentsAbs, ctx) }],
  });
}

export const opencodeAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 1,
  displayName: 'opencode',
  supportsProjectScope: true,

  /** `<home>/.config/opencode/` 디렉터리(또는 symlink)가 있으면 설치됨. */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = join(ctx.home, '.config', 'opencode');
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    const emitter = createEmitter();
    const counts = newCounts();
    if (scope.kind === 'global') {
      await scanGlobal(ctx, emitter, join(ctx.home, '.config', 'opencode'), counts);
    } else {
      await scanProject(ctx, emitter, scope.projectPath);
    }
    return emitter.output();
  },
};
