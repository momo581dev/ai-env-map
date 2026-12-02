/**
 * Claude Code plugin.json 필드별 규칙(3b 단계).
 *
 * - skills: 기본 skills/에 추가, commands·agents: 기본 디렉터리 대체,
 *   hooks·mcpServers: 기본 파일과 병합(경로·인라인·배열), 인라인 선언은
 *   core/mcp의 지문·정제 경로를 그대로 쓴다.
 * - 루트 밖·절대경로는 무시, .mcpb/.dxt 번들은 열지 않고 정보만 남긴다.
 * - 픽스처·ctx 생성은 helpers/manifest-fixture.ts를 쓴다. 실제 홈은 읽지 않는다.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { McpServerNode, PluginNode, SubagentNode } from '@ai-env/schema';
import { scanPlugins } from '../../src/adapters/claude-code/plugins';
import type { AdapterOutput } from '../../src/context';
import { makeManifestCtx, makeManifestHome } from './helpers/manifest-fixture';

const FIELDS = 'plugin:claude-code:user:fields@mkt';
const ESCAPE = 'plugin:claude-code:user:escape@mkt';
const CACHE = '~/.claude/plugins/cache/mkt';
const HOOK = (event: string, i: number): string => `hook:claude-code:global:fields@mkt:${event}:${i}`;
const MCP = (name: string): string => `mcpdecl:claude-code:global:fields@mkt:${name}`;

describe('plugin.json 필드별 규칙(fields@mkt)', () => {
  let home: string;
  let out: AdapterOutput;

  beforeAll(async () => {
    home = await makeManifestHome();
    out = await scanPlugins(makeManifestCtx(home), { kind: 'global' });
  });

  it('skills: 기본 skills/에 매니페스트 경로가 추가된다(3개)', () => {
    expect(out.nodes.some((n) => n.id === `skill:${CACHE}/fields/1.0.0/skills/default-skill`)).toBe(true);
    expect(out.nodes.some((n) => n.id === `skill:${CACHE}/fields/1.0.0/extra-skills/extra-skill`)).toBe(true);
    expect(out.nodes.some((n) => n.id === `skill:${CACHE}/fields/1.0.0/more-skills/more-skill`)).toBe(true);
  });

  it('commands: 매니페스트 디렉터리로 대체되어 commandCount 2', () => {
    const node = out.nodes.find((n): n is PluginNode => n.id === FIELDS);
    expect(node?.commandCount).toBe(2);
  });

  it('agents: 대체 디렉터리의 .md만 — custom-agent 노드, notes.txt 제외', () => {
    const agent = out.nodes.find((n): n is SubagentNode => n.id === 'agent:claude-code:global:fields@mkt:custom-agent');
    expect(agent).toBeDefined();
    expect(agent?.occurrences[0]?.path.path).toBe(`${CACHE}/fields/1.0.0/custom-agents/custom-agent.md`);
    expect(out.nodes.some((n) => n.name === 'notes.txt')).toBe(false);
  });

  it('hooks: 기본 hooks.json + 경로 파일 + 인라인 병합, 이벤트별 인덱스 연속', () => {
    const hooks = [HOOK('PreToolUse', 0), HOOK('PreToolUse', 1), HOOK('PostToolUse', 0), HOOK('PostToolUse', 1)];
    for (const id of hooks) {
      const node = out.nodes.find((n) => n.id === id);
      expect(node).toBeDefined();
      expect(out.edges.some((e) => e.kind === 'contains' && e.from === FIELDS && e.to === id)).toBe(true);
    }
    // 순서 확인: 기본 hooks.json(0) → extra-hooks.json(1·PostToolUse 0) → 인라인(PostToolUse 1).
    const first = out.nodes.find((n) => n.id === HOOK('PreToolUse', 0));
    expect(first && 'matcher' in first ? first.matcher : undefined).toBe('Bash');
    const inline = out.nodes.find((n) => n.id === HOOK('PostToolUse', 1));
    expect(inline && 'matcher' in inline ? inline.matcher : undefined).toBe('Read');
    expect(inline && 'occurrences' in inline ? inline.occurrences[0]?.evidence[0]?.file : undefined).toBe(`${CACHE}/fields/1.0.0/.claude-plugin/plugin.json`);
  });

  it('mcpServers: .mcp.json + 경로 파일 + 인라인 병합(3개 선언)', () => {
    const fileMcp = out.nodes.find((n): n is McpServerNode => n.id === MCP('file-mcp'));
    expect(fileMcp?.transport).toBe('stdio');
    const pathMcp = out.nodes.find((n): n is McpServerNode => n.id === MCP('path-mcp'));
    expect(pathMcp?.transport).toBe('http');
    const inline = out.nodes.find((n): n is McpServerNode => n.id === MCP('inline-mcp'));
    expect(inline).toBeDefined();
  });

  it('mcpServers 인라인: core/mcp 경로로 지문이 만들어진다(16자), 근거는 매니페스트', () => {
    const inline = out.nodes.find((n): n is McpServerNode => n.id === MCP('inline-mcp'));
    expect(inline?.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(inline?.command).toBe('node');
    expect(inline?.args).toEqual(['inline-server.js', '--port', '8080']);
    expect(inline?.envKeys).toEqual([]);
    expect(inline?.occurrences[0]?.evidence[0]?.file).toBe(`${CACHE}/fields/1.0.0/.claude-plugin/plugin.json`);
    expect(inline?.occurrences[0]?.evidence[0]?.keyPath).toBe('mcpServers.inline-mcp');
  });
});

describe('루트 밖 경로·번들 무시(escape@mkt)', () => {
  let out: AdapterOutput;
  let ctx: ReturnType<typeof makeManifestCtx>;

  beforeAll(async () => {
    const home = await makeManifestHome();
    ctx = makeManifestCtx(home);
    out = await scanPlugins(ctx, { kind: 'global' });
  });

  it('루트 밖·절대경로·번들은 읽지 않는다 — 대상 파일이 있어도 노드가 없다', () => {
    expect(out.nodes.some((n) => n.id === `skill:${CACHE}/escape/outside-skills/outside-skill`)).toBe(false);
    expect(out.nodes.some((n) => n.name === 'outside-agent')).toBe(false);
    expect(out.nodes.some((n) => n.kind === 'hook-group' && n.occurrences[0]?.tool === 'claude-code' && n.occurrences[0]?.via === 'escape@mkt')).toBe(false);
    expect(out.nodes.some((n) => n.kind === 'mcp-server' && n.occurrences[0]?.via === 'escape@mkt')).toBe(false);
  });

  it('무시 대상·번들에 파일 접근 기록이 없다', () => {
    const log = ctx.fs.accessLog;
    for (const forbidden of ['outside-skills', 'outside-agents', 'outside-hooks.json', 'abs-skills', 'abs-mcp.json', 'bundle.mcpb']) {
      expect(log.some((p) => p.includes(forbidden))).toBe(false);
    }
  });

  it('번들 경로는 오류가 아니라 "읽을 수 없는 번들" 정보로 표시된다', () => {
    const node = out.nodes.find((n) => n.id === ESCAPE);
    const note = node?.occurrences[0]?.evidence[0]?.note ?? '';
    expect(note).toContain('번들');
    expect(note).toContain('bundle.mcpb');
    expect(out.errors).toHaveLength(0);
  });
});
