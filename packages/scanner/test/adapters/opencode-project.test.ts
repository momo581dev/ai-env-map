/**
 * opencode 어댑터 프로젝트 스코프·오류 시나리오(5단계).
 *
 * - 프로젝트 설정(projects/demo/opencode.json)의 MCP badge 'project' 검증.
 * - <p>/AGENTS.md → instruction 노드 + tool `contains` 엣지 검증.
 * - accessLog: .before-*·temp_*.json·service.json 미접속 검증.
 * - 깨진 opencode.jsonc: PARSE ScanError + parse-error 경고.
 * - 출력에 tmp 홈 절대경로 없음 검증.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { InstructionNode, McpServerNode, ToolNode } from '@ai-env/schema';
import { opencodeAdapter } from '../../src/adapters/opencode';
import { makeOpenCodeCtx, makeOpenCodeHome } from './helpers/opencode-fixture';

const TOOL_ID = 'tool:opencode';

describe('프로젝트 스코프(projects/demo)', () => {
  it('프로젝트 opencode.json의 mcp: badge project', async () => {
    const home = await makeOpenCodeHome();
    const ctx = makeOpenCodeCtx(home);
    const out = await opencodeAdapter.scan(ctx, {
      kind: 'project',
      projectPath: join(home, 'projects', 'demo'),
    });
    const mcp = out.nodes.find((n): n is McpServerNode => n.kind === 'mcp-server' && n.name === 'proj-mcp');
    expect(mcp).toBeDefined();
    expect(mcp?.transport).toBe('http');
    expect(mcp?.occurrences[0]?.scope).toBe('project');
    expect(mcp?.occurrences[0]?.badge).toBe('project');
    expect(mcp?.occurrences[0]?.path.path).toBe('~/projects/demo/opencode.json');
    const edge = out.edges.find((e) => e.kind === 'contains' && e.to === mcp?.id);
    expect(edge?.from).toBe(TOOL_ID);
  });

  it('프로젝트 AGENTS.md: instruction 노드 + tool contains 엣지', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), {
      kind: 'project',
      projectPath: join(home, 'projects', 'demo'),
    });
    const instr = out.nodes.find((n): n is InstructionNode => n.kind === 'instruction');
    expect(instr?.id).toBe('instr:~/projects/demo/AGENTS.md');
    expect(instr?.role).toBe('agents-md');
    expect(JSON.stringify(out)).not.toContain('프로젝트 규칙 한 줄');
    const edge = out.edges.find((e) => e.kind === 'contains' && e.to === instr?.id);
    expect(edge?.from).toBe(TOOL_ID);
    expect(edge?.confidence).toBe('confirmed');
  });
});

describe('읽기 방어·오류 시나리오', () => {
  it('accessLog: .before-*·temp_*.json·service.json을 읽지 않는다', async () => {
    const home = await makeOpenCodeHome();
    const ctx = makeOpenCodeCtx(home);
    await opencodeAdapter.scan(ctx, { kind: 'global' });
    const log = ctx.fs.accessLog;
    for (const forbidden of ['.before-moa', 'temp_opencode.json', 'service.json']) {
      expect(log.some((p) => p.includes(forbidden))).toBe(false);
    }
  });

  it('깨진 opencode.jsonc: PARSE ScanError + parse-error 경고, 나머지는 계속 진행', async () => {
    const home = await makeOpenCodeHome();
    await writeFile(join(home, '.config', 'opencode', 'opencode.jsonc'), '{ broken json ]', 'utf8');
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    const err = out.errors.find((e) => e.code === 'PARSE');
    expect(err?.adapter).toBe('opencode');
    expect(err?.path).toBe('~/.config/opencode/opencode.jsonc');
    expect(err?.reason).not.toContain('{');
    expect(out.warnings.some((w) => w.kind === 'parse-error' && w.evidence[0]?.file === err?.path)).toBe(true);
    // 플러그인·skills 등 나머지 항목은 계속 스캔된다.
    expect(out.nodes.filter((n) => n.kind === 'plugin')).toHaveLength(2);
    const tool = out.nodes.find((n): n is ToolNode => n.kind === 'tool');
    expect(tool?.counts.mcp).toBe(0);
  });

  it('출력 JSON에 tmp 홈 절대경로 없음', async () => {
    const home = await makeOpenCodeHome();
    const out = await opencodeAdapter.scan(makeOpenCodeCtx(home), { kind: 'global' });
    expect(JSON.stringify(out)).not.toContain(home);
  });
});
