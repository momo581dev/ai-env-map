/**
 * Tier 2 어댑터 테스트(7단계).
 *
 * - 5개 모두 installed. cursor MCP 2개(envKeys·headerKeys)·skills 1,
 *   gemini instruction(본문 없음)·MCP 1, antigravity args `<redacted>`,
 *   vscode 빈 파일 → MCP 0·오류 0·경고 0, claude-desktop MCP 0·오류 0.
 * - decoy 파일(oauth_creds.json 등)은 accessLog에 없어야 하고, 결과에는
 *   `dummy`·`SECRET_SENTINEL`이 없어야 한다.
 * - 깨진 cursor mcp.json → PARSE + parse-error.
 * 실제 홈은 읽지 않는다(fixtures/tier2만).
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { McpServerNode, ToolNode } from '@ai-env/schema';
import { cursorAdapter } from '../../src/adapters/tier2/cursor';
import { geminiAdapter } from '../../src/adapters/tier2/gemini';
import { antigravityAdapter } from '../../src/adapters/tier2/antigravity';
import { vscodeAdapter } from '../../src/adapters/tier2/vscode';
import { claudeDesktopAdapter } from '../../src/adapters/tier2/claude-desktop';
import { makeTier2Ctx, makeTier2Home } from './helpers/tier2-fixture';

function asTool(nodes: readonly { kind: string }[]): ToolNode | undefined {
  return nodes.find((n): n is ToolNode => n.kind === 'tool');
}
function mcpNodes(nodes: readonly { kind: string }[]): McpServerNode[] {
  return nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
}

describe('Tier 2 어댑터', () => {
  it('5개 모두 installed(설치 루트 각각)', async () => {
    const home = await makeTier2Home();
    const ctx = makeTier2Ctx(home);
    await expect(cursorAdapter.detect(ctx)).resolves.toEqual({ installed: true, roots: [join(home, '.cursor')] });
    await expect(geminiAdapter.detect(ctx)).resolves.toEqual({ installed: true, roots: [join(home, '.gemini')] });
    await expect(antigravityAdapter.detect(ctx)).resolves.toEqual({ installed: true, roots: [join(home, '.gemini', 'antigravity')] });
    await expect(vscodeAdapter.detect(ctx)).resolves.toEqual({ installed: true, roots: [join(home, 'Library', 'Application Support', 'Code', 'User')] });
    await expect(claudeDesktopAdapter.detect(ctx)).resolves.toEqual({ installed: true, roots: [join(home, 'Library', 'Application Support', 'Claude')] });
  });

  it('cursor: MCP 2개·envKeys·headerKeys·counts.skills 1', async () => {
    const home = await makeTier2Home();
    const out = await cursorAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    const tool = asTool(out.nodes);
    expect(tool?.counts).toEqual({ mcp: 2, instructions: 0, skills: 1 });
    expect(mcpNodes(out.nodes)).toHaveLength(2);
    const fs = mcpNodes(out.nodes).find((m) => m.name === 'fs-tools');
    expect(fs?.envKeys).toEqual(['API_KEY']);
    const web = mcpNodes(out.nodes).find((m) => m.name === 'web-docs');
    expect(web?.transport).toBe('http');
    expect(web?.headerKeys).toEqual(['Authorization']);
    const json = JSON.stringify(out);
    expect(json).not.toContain('dummy');
    expect(json).not.toContain('SECRET_SENTINEL');
  });

  it('gemini: instruction(본문 없음)·MCP 1', async () => {
    const home = await makeTier2Home();
    const out = await geminiAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    const tool = asTool(out.nodes);
    expect(tool?.counts).toEqual({ mcp: 1, instructions: 1, skills: 0 });
    const instr = out.nodes.find((n) => n.kind === 'instruction');
    expect(instr?.role).toBe('gemini-md');
    expect(mcpNodes(out.nodes)).toHaveLength(1);
    expect(JSON.stringify(out)).not.toContain('SECRET_SENTINEL_INSTR');
  });

  it('antigravity: args의 민감값은 <redacted>', async () => {
    const home = await makeTier2Home();
    const out = await antigravityAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    expect(asTool(out.nodes)?.counts).toEqual({ mcp: 1, instructions: 0, skills: 0 });
    const mcp = mcpNodes(out.nodes)[0];
    expect(mcp?.args).toEqual(['-y', 'search-mcp', '--token', '<redacted>']);
    expect(JSON.stringify(out)).not.toContain('SECRET_SENTINEL_ARG');
  });

  it('vscode: 빈 mcp.json → MCP 0·오류 0·경고 0', async () => {
    const home = await makeTier2Home();
    const out = await vscodeAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    expect(mcpNodes(out.nodes)).toHaveLength(0);
    expect(asTool(out.nodes)?.counts).toEqual({ mcp: 0, instructions: 0, skills: 0 });
    expect(out.errors).toHaveLength(0);
    expect(out.warnings).toHaveLength(0);
  });

  it('claude-desktop: mcpServers 없음 → MCP 0·오류 0', async () => {
    const home = await makeTier2Home();
    const out = await claudeDesktopAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    expect(mcpNodes(out.nodes)).toHaveLength(0);
    expect(asTool(out.nodes)?.counts).toEqual({ mcp: 0, instructions: 0, skills: 0 });
    expect(out.errors).toHaveLength(0);
  });

  it('decoy 파일은 읽지 않는다(accessLog에 없음)', async () => {
    const home = await makeTier2Home();
    const ctx = makeTier2Ctx(home);
    for (const a of [cursorAdapter, geminiAdapter, antigravityAdapter, vscodeAdapter, claudeDesktopAdapter]) {
      await a.scan(ctx, { kind: 'global' });
    }
    const log = ctx.fs.accessLog;
    for (const decoy of ['oauth_creds.json', 'google_accounts.json', 'GEMINI.md.backup.1', 'mcp_oauth_tokens.json']) {
      expect(log.some((p) => p.endsWith(decoy))).toBe(false);
    }
  });

  it('깨진 cursor mcp.json → PARSE + parse-error', async () => {
    const home = await makeTier2Home();
    await writeFile(join(home, '.cursor', 'mcp.json'), '{ "mcpServers": { "x": ]', 'utf8');
    const out = await cursorAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    expect(out.errors.some((e) => e.code === 'PARSE' && e.adapter === 'cursor')).toBe(true);
    expect(out.warnings.some((w) => w.kind === 'parse-error')).toBe(true);
  });
});
