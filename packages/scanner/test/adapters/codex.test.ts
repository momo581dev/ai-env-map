/**
 * Codex 어댑터 전역 스코프(6단계).
 *
 * - detect·ToolNode(defaultModel·features·counts)·hookedBy orca notify 흔적.
 * - MCP 정제(args·url·envKeys)·근거 줄(tomlHeaderLine)·plugins 캐시 버전.
 * - skills(.system hidden)·hooks 0·AGENTS.md 본문 미저장·accessLog 방어.
 * - 픽스처·ctx 생성은 helpers/codex-fixture.ts. 실제 홈은 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { McpServerNode, PluginNode, SkillNode, ToolNode } from '@ai-env/schema';
import { codexAdapter } from '../../src/adapters/codex';
import { tomlHeaderLine } from '../../src/adapters/codex/config';
import { makeCodexCtx, makeCodexHome } from './helpers/codex-fixture';

const TOOL_ID = 'tool:codex';
const asTool = (nodes: readonly { kind: string }[]): ToolNode | undefined => nodes.find((n): n is ToolNode => n.kind === 'tool');
const asMcp = (nodes: readonly { kind: string; name?: string }[], name: string): McpServerNode | undefined =>
  nodes.find((n): n is McpServerNode => n.kind === 'mcp-server' && n.name === name);
const globalScan = async (home: string) => codexAdapter.scan(makeCodexCtx(home), { kind: 'global' });

describe('codex 전역 스코프', () => {
  it('detect: .codex/ 디렉터리가 있으면 installed', async () => {
    const home = await makeCodexHome();
    expect(await codexAdapter.detect(makeCodexCtx(home))).toEqual({ installed: true, roots: [join(home, '.codex')] });
  });

  it('ToolNode: defaultModel·features·counts·roots', async () => {
    const home = await makeCodexHome();
    const tool = asTool((await globalScan(home)).nodes);
    expect(tool?.id).toBe(TOOL_ID);
    expect(tool?.name).toBe('Codex CLI');
    expect(tool?.tier).toBe(1);
    expect(tool?.defaultModel).toBe('gpt-5.1-codex');
    expect(tool?.features).toEqual({ multi_agent: true, js_repl: false });
    expect(tool?.counts).toEqual({ subagents: 3, skills: 2, mcp: 3, plugins: 2, instructions: 1, hooks: 0 });
    expect(tool?.roots).toEqual(['~/.codex']);
  });

  it('notify Orca 흔적: tool:codex → orch:orca hookedBy confirmed, notify 값 미저장', async () => {
    const out = await globalScan(await makeCodexHome());
    const edge = out.edges.find((e) => e.kind === 'hookedBy' && e.from === TOOL_ID && e.to === 'orch:orca');
    expect(edge?.confidence).toBe('confirmed');
    expect(edge?.evidence[0]?.file).toBe('~/.codex/config.toml');
    expect(edge?.evidence[0]?.keyPath).toBe('notify');
    expect(JSON.stringify(out)).not.toContain('agent-hooks');
  });

  it('mcp xcode: stdio·args 정제·envKeys·근거 줄이 [mcp_servers.xcode] 줄과 일치', async () => {
    const home = await makeCodexHome();
    const out = await globalScan(home);
    const xcode = asMcp(out.nodes, 'xcode');
    expect(xcode?.transport).toBe('stdio');
    expect(xcode?.command).toBe('npx');
    expect(xcode?.args).toEqual(['-y', 'xcode-mcp', '--api-key', '<redacted>']);
    expect(xcode?.envKeys).toEqual(['TOKEN']);
    const text = await readFile(join(home, '.codex', 'config.toml'), 'utf8');
    const ev = xcode?.occurrences[0]?.evidence[0];
    expect(ev?.line).toBe(tomlHeaderLine(text, '[mcp_servers.xcode]'));
    expect(ev?.keyPath).toBe('mcp_servers.xcode');
  });

  it('mcp remote: http·url 정제, 결과에 dummy·SECRET_SENTINEL 없음', async () => {
    const out = await globalScan(await makeCodexHome());
    const remote = asMcp(out.nodes, 'remote');
    expect(remote?.transport).toBe('http');
    expect(remote?.url).toBe('https://h.example.invalid/mcp?token=%3Credacted%3E');
    const json = JSON.stringify(out);
    expect(json).not.toContain('dummy');
    expect(json).not.toContain('SECRET_SENTINEL');
  });

  it('plugins: p1 활성 버전·p2 미활성·marketplace source git', async () => {
    const out = await globalScan(await makeCodexHome());
    const p1 = out.nodes.find((n): n is PluginNode => n.id === 'plugin:codex:p1@mk');
    expect(p1?.enabled).toBe(true);
    expect(p1?.version).toBe('1.0.0');
    expect(p1?.manifest.location).toBe('.codex-plugin');
    expect(p1?.otherCachedVersions).toEqual(['0.9.0']);
    expect(p1?.marketplaceSource?.source).toBe('git');
    const p2 = out.nodes.find((n): n is PluginNode => n.id === 'plugin:codex:p2@mk');
    expect(p2?.enabled).toBe(false);
    expect(p2?.manifest.location).toBe('none');
  });

  it('skills: cmux(숨김 아님)·imagegen(숨김), empty-dir 없음', async () => {
    const out = await globalScan(await makeCodexHome());
    const skills = out.nodes.filter((n): n is SkillNode => n.kind === 'skill');
    expect(skills).toHaveLength(2);
    expect(skills.find((s) => s.dirName === 'cmux')?.hidden).toBe(false);
    expect(skills.find((s) => s.dirName === 'imagegen')?.hidden).toBe(true);
    expect(skills.some((s) => s.dirName === 'empty-dir')).toBe(false);
  });

  it('hooks 노드 0, AGENTS.md instruction(본문 미저장)', async () => {
    const out = await globalScan(await makeCodexHome());
    expect(out.nodes.filter((n) => n.kind === 'hook-group')).toHaveLength(0);
    const instr = out.nodes.find((n) => n.kind === 'instruction');
    expect(instr?.id).toBe('instr:~/.codex/AGENTS.md');
    expect(instr?.role).toBe('agents-md');
    expect(JSON.stringify(out)).not.toContain('SECRET_SENTINEL_INSTR');
  });

  it('accessLog: 화이트리스트 밖 decoy 파일을 읽지 않는다', async () => {
    const home = await makeCodexHome();
    const ctx = makeCodexCtx(home);
    await codexAdapter.scan(ctx, { kind: 'global' });
    for (const f of ['custom.config.toml', 'config.toml.bak', 'vibe_key.sh', 'history.jsonl', 'state_5.sqlite']) {
      expect(ctx.fs.accessLog.some((p) => p.endsWith(f))).toBe(false);
    }
  });

  it('출력 JSON에 tmp 홈 절대경로 없음', async () => {
    const home = await makeCodexHome();
    const out = await globalScan(home);
    expect(JSON.stringify(out)).not.toContain(home);
  });
});
