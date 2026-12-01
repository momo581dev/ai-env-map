/**
 * Codex 서브에이전트(6단계).
 *
 * - `~/.codex/agents/` 2단계 고정(카테고리)·toml 포맷·frontmatterKeys.
 * - invokes inferred: 본문 `opencode run`(저장 금지, 메모리만 검사),
 *   ToolId가 아닌 `--agent` 대상은 엣지 없음.
 * - 에이전트 단위 `[mcp_servers.*]`는 via=에이전트 이름.
 * - 깨진 config.toml → PARSE + parse-error, agents·skills는 계속 수집.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { McpServerNode, SubagentNode, ToolNode } from '@ai-env/schema';
import { codexAdapter } from '../../src/adapters/codex';
import { makeCodexCtx, makeCodexHome } from './helpers/codex-fixture';

const TOOL_ID = 'tool:codex';
const asAgents = (nodes: readonly { kind: string }[]) => nodes.filter((n): n is SubagentNode => n.kind === 'subagent');
const globalScan = async (home: string) => codexAdapter.scan(makeCodexCtx(home), { kind: 'global' });

describe('codex 서브에이전트', () => {
  it('3개: category·sandboxMode·toml 포맷·frontmatterKeys 정렬', async () => {
    const out = await globalScan(await makeCodexHome());
    const agents = asAgents(out.nodes);
    expect(agents).toHaveLength(3);
    const api = agents.find((a) => a.id === 'agent:codex:global:-:api-designer');
    expect(api?.category).toBe('01-core');
    expect(api?.sandboxMode).toBe('workspace-write');
    expect(api?.format).toBe('toml');
    expect(api?.model).toBe('gpt-5.1-codex');
    expect(api?.effort).toBe('high');
    expect(api?.frontmatterKeys).toEqual(['description', 'developer_instructions', 'model', 'model_reasoning_effort', 'name', 'sandbox_mode']);
    expect(agents.find((a) => a.name === 'backend')?.category).toBe('01-core');
    expect(agents.find((a) => a.name === 'researcher')?.category).toBe('02-research');
    const contains = out.edges.filter((e) => e.kind === 'contains' && e.from === TOOL_ID && e.to.startsWith('agent:codex:'));
    expect(contains).toHaveLength(3);
  });

  it('invokes: opencode run → tool:opencode inferred, ToolId 아님 --agent은 엣지 없음', async () => {
    const out = await globalScan(await makeCodexHome());
    const invokes = out.edges.filter((e) => e.kind === 'invokes');
    expect(invokes).toHaveLength(1);
    expect(invokes[0]?.from).toBe('agent:codex:global:-:api-designer');
    expect(invokes[0]?.to).toBe('tool:opencode');
    expect(invokes[0]?.confidence).toBe('inferred');
    expect(invokes[0]?.evidence[0]?.line).toBeDefined();
  });

  it('developer_instructions 본문 미저장: 값만 버리고 키 이름만 남김', async () => {
    const out = await globalScan(await makeCodexHome());
    const json = JSON.stringify(out);
    expect(json).not.toContain('SECRET_SENTINEL_DEVINST');
    expect(json).not.toContain('위임한다');
    const api = asAgents(out.nodes).find((a) => a.id === 'agent:codex:global:-:api-designer');
    expect(api?.frontmatterKeys).toContain('developer_instructions');
  });

  it('에이전트 단위 mcp docs: http·via researcher·agent → mcp contains', async () => {
    const out = await globalScan(await makeCodexHome());
    const docs = out.nodes.find((n): n is McpServerNode => n.kind === 'mcp-server' && n.name === 'docs');
    expect(docs).toBeDefined();
    expect(docs?.transport).toBe('http');
    expect(docs?.occurrences[0]?.via).toBe('researcher');
    expect(docs?.occurrences[0]?.scope).toBe('global');
    expect(docs?.occurrences[0]?.badge).toBe('global');
    const edge = out.edges.find((e) => e.kind === 'contains' && e.to === docs?.id);
    expect(edge?.from).toBe('agent:codex:global:-:researcher');
    expect(edge?.confidence).toBe('confirmed');
  });

  it('깨진 config.toml: PARSE + parse-error, agents·skills 계속 수집', async () => {
    const home = await makeCodexHome();
    await writeFile(join(home, '.codex', 'config.toml'), 'model = [', 'utf8');
    const out = await globalScan(home);
    const err = out.errors.find((e) => e.code === 'PARSE');
    expect(err?.adapter).toBe('codex');
    expect(err?.path).toBe('~/.codex/config.toml');
    expect(err?.reason).not.toContain('model');
    expect(out.warnings.some((w) => w.kind === 'parse-error' && w.evidence[0]?.file === '~/.codex/config.toml')).toBe(true);
    const tool = out.nodes.find((n): n is ToolNode => n.kind === 'tool');
    expect(tool?.defaultModel).toBeUndefined();
    expect(tool?.features).toBeUndefined();
    expect(tool?.counts.subagents).toBe(3);
    expect(tool?.counts.skills).toBe(2);
    expect(tool?.counts.mcp).toBe(1);
  });
});
