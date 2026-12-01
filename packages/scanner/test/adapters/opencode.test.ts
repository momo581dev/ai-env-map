/**
 * opencode 어댑터 전역 스코프(5단계).
 *
 * - detect·ToolNode·provider(비밀값 미저장)·MCP(정제·jsoncLineOf 근거 줄)·
 *   instructions·skills·plugins(hookedBy) 검증.
 * - 픽스처·ctx 생성은 helpers/opencode-fixture.ts를 쓴다. 실제 홈은 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { McpServerNode, ModelProviderNode, ToolNode } from '@ai-env/schema';
import { jsoncLineOf } from '../../src/core/parsers';
import { opencodeAdapter } from '../../src/adapters/opencode';
import { makeOpenCodeCtx, makeOpenCodeHome } from './helpers/opencode-fixture';

const TOOL_ID = 'tool:opencode';

function asTool(nodes: readonly { kind: string }[]): ToolNode | undefined {
  return nodes.find((n): n is ToolNode => n.kind === 'tool');
}

function asMcp(nodes: readonly { kind: string; id: string; name: string }[], name: string): McpServerNode | undefined {
  return nodes.find((n): n is McpServerNode => n.kind === 'mcp-server' && n.name === name);
}

describe('opencode 전역 스코프', () => {
  it('detect: .config/opencode/ 디렉터리가 있으면 installed', async () => {
    const home = await makeOpenCodeHome();
    const res = await opencodeAdapter.detect(makeOpenCodeCtx(home));
    expect(res).toEqual({ installed: true, roots: [join(home, '.config', 'opencode')] });
  });

  it('ToolNode: defaultModel·smallModel·counts', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const tool = asTool(out.nodes);
    expect(tool?.id).toBe(TOOL_ID);
    expect(tool?.name).toBe('opencode');
    expect(tool?.tier).toBe(1);
    expect(tool?.defaultModel).toBe('acme/m1');
    expect(tool?.smallModel).toBe('acme/m-small');
    expect(tool?.counts).toEqual({ models: 1, mcp: 2, skills: 1, plugins: 2, instructions: 1 });
    expect(tool?.roots).toEqual(['~/.config/opencode']);
  });

  it('provider: optionKeys·modelIds, 비밀값·baseURL 값 없음', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const p = out.nodes.find((n): n is ModelProviderNode => n.kind === 'model-provider');
    expect(p?.id).toBe('provider:opencode:acme');
    expect(p?.name).toBe('Acme');
    expect(p?.npm).toBe('@ai-sdk/openai-compatible');
    expect(p?.optionKeys).toEqual(['apiKey', 'baseURL']);
    expect(p?.modelIds).toEqual(['m-small', 'm1']);
    const json = JSON.stringify(out);
    expect(json).not.toContain('SECRET_SENTINEL_OC');
    expect(json).not.toContain('SECRET_SENTINEL_BASEURL');
  });

  it('mcp local-a: stdio·args 정제·envKeys·enabled·근거 줄이 픽스처 실제 줄과 일치', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const local = asMcp(out.nodes, 'local-a');
    expect(local?.transport).toBe('stdio');
    expect(local?.command).toBe('npx');
    expect(local?.args).toEqual(['-y', 'pkg-a', '--token', '<redacted>']);
    expect(local?.envKeys).toEqual(['API_KEY']);
    expect(local?.enabled).toBe(true);
    const cfgText = await readFile(join(home, '.config', 'opencode', 'opencode.jsonc'), 'utf8');
    const expected = jsoncLineOf(cfgText, ['mcp', 'local-a']);
    expect(expected).toBeDefined();
    const ev = local?.occurrences[0]?.evidence[0];
    expect(ev?.line).toBe(expected);
    expect(ev?.keyPath).toBe('mcp.local-a');
  });

  it('mcp remote-b: http, url에 userinfo·쿼리 값 없음, 결과에 dummy·SECRET_SENTINEL 없음', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const remote = asMcp(out.nodes, 'remote-b');
    expect(remote?.transport).toBe('http');
    // sanitizeUrl은 URL 표준대로 <redacted>를 퍼센트 인코딩한다(core 테스트와 동일).
    expect(remote?.url).toBe('https://h.example.invalid/mcp?k=<redacted>');
    const json = JSON.stringify(out);
    expect(json).not.toContain('dummy');
    expect(json).not.toContain('SECRET_SENTINEL');
  });

  it('instructions: ~/.ai/AGENTS.md references 엣지(confirmed·line), glob 항목은 노드 없음', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const instr = out.nodes.find((n) => n.kind === 'instruction');
    expect(instr?.id).toBe('instr:~/.ai/AGENTS.md');
    expect(JSON.stringify(out)).not.toContain('SECRET_SENTINEL_INSTR');
    const edge = out.edges.find((e) => e.kind === 'references' && e.from === TOOL_ID);
    expect(edge?.to).toBe('instr:~/.ai/AGENTS.md');
    expect(edge?.confidence).toBe('confirmed');
    expect(edge?.evidence[0]?.file).toBe('~/.config/opencode/opencode.jsonc');
    expect(edge?.evidence[0]?.line).toBeDefined();
    expect(out.nodes.some((n) => n.kind === 'instruction' && n.name.includes('*'))).toBe(false);
    expect(out.nodes.filter((n) => n.kind === 'instruction')).toHaveLength(1);
  });

  it('skills: oc-skill 노드', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const skill = out.nodes.find((n) => n.kind === 'skill');
    expect(skill?.name).toBe('oc-skill');
    expect(String(skill?.id)).toContain('skills/oc-skill');
  });

  it('plugins: 2개, orca-opencode-status enabled true, other-plugin unknown, hookedBy 엣지', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const plugins = out.nodes.filter((n) => n.kind === 'plugin');
    expect(plugins).toHaveLength(2);
    const orca = plugins.find((n) => n.id === 'plugin:opencode:-:orca-opencode-status.js');
    expect((orca as { enabled?: unknown } | undefined)?.enabled).toBe(true);
    const other = plugins.find((n) => n.id === 'plugin:opencode:-:other-plugin');
    expect((other as { enabled?: unknown } | undefined)?.enabled).toBe('unknown');
    const hooked = out.edges.find((e) => e.kind === 'hookedBy' && e.from === TOOL_ID && e.to === 'orch:orca');
    expect(hooked).toBeDefined();
    expect(hooked?.confidence).toBe('confirmed');
    expect(hooked?.evidence[0]?.note).toBe('Orca 상태 플러그인');
  });
});
