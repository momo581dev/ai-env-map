/**
 * 리뷰 H4 Tier 2 어댑터 테스트.
 *
 * - Gemini settings.json의 `httpUrl`, Cursor mcp.json의 `serverUrl`을 url로
 *   읽는다(폴백 사슬: url → httpUrl('http' 힌트) → serverUrl).
 * - command·url이 모두 없는 선언(예: Cursor의 빈 항목)은 transport unknown이고,
 *   지문이 선언마다 고유라 서로 다른 정규 노드로 남는다(병합 금지·이름충돌 없음).
 * - 링커를 통과한 최종 결과 기준으로 검증한다.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { writeFile } from 'node:fs/promises';
import type { McpServerNode, ScanResult } from '@ai-env/schema';
import { runScan } from '@ai-env/scanner';
import { cursorAdapter } from '../../src/adapters/tier2/cursor';
import { geminiAdapter } from '../../src/adapters/tier2/gemini';
import { makeTier2Ctx, makeTier2Home } from './helpers/tier2-fixture';

function mcpOf(result: ScanResult, name: string): McpServerNode | undefined {
  return result.nodes.find(
    (n): n is McpServerNode => n.kind === 'mcp-server' && (n.name === name || n.aliases.includes(name)),
  );
}

describe('Tier 2 url 폴백(리뷰 H4)', () => {
  it('gemini httpUrl → 원격 노드, cursor serverUrl → 서로 다른 정규 노드 2개', async () => {
    const home = await makeTier2Home();
    await writeFile(
      join(home, '.gemini', 'settings.json'),
      JSON.stringify({ mcpServers: { g1: { httpUrl: 'https://one.example.invalid/mcp' } } }),
      'utf8',
    );
    await writeFile(
      join(home, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { c1: { serverUrl: 'https://two.example.invalid/mcp' } } }),
      'utf8',
    );
    const result = await runScan({ home, adapters: [geminiAdapter, cursorAdapter] });
    const g1 = mcpOf(result, 'g1');
    const c1 = mcpOf(result, 'c1');
    expect(g1).toBeDefined();
    expect(c1).toBeDefined();
    expect(g1?.id).not.toBe(c1?.id);
    expect(g1?.id).toMatch(/^mcp:fp:[0-9a-f]{16}$/);
    expect(c1?.id).toMatch(/^mcp:fp:[0-9a-f]{16}$/);
    expect(g1?.transport).toBe('http');
    expect(g1?.url).toBe('https://one.example.invalid/mcp');
    expect(c1?.transport).toBe('http');
    expect(c1?.url).toBe('https://two.example.invalid/mcp');
    expect(result.warnings.some((w) => w.kind === 'mcp-name-conflict')).toBe(false);
  });

  it('cursor 빈 항목 2개({a:{},b:{}})는 노드 2개·공유 아님·name-conflict 없음', async () => {
    const home = await makeTier2Home();
    await writeFile(join(home, '.cursor', 'mcp.json'), JSON.stringify({ mcpServers: { a: {}, b: {} } }), 'utf8');
    const out = await cursorAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    const decls = out.nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(decls).toHaveLength(2);
    // unknown transport이지만 지문이 서로 다르다(선언마다 고유, 리뷰 H4).
    expect(new Set(decls.map((d) => d.fingerprint)).size).toBe(2);
    expect(decls.every((d) => d.transport === 'unknown')).toBe(true);

    const result = await runScan({ home, adapters: [cursorAdapter] });
    const canonical = result.nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(canonical).toHaveLength(2);
    expect(canonical.every((n) => n.id.startsWith('mcp:fp:'))).toBe(true);
    // 지문 노드 1개에 occurrence 2개로 합쳐진 "공유 MCP"가 아니다(각각 1개).
    for (const n of canonical) expect(n.occurrences).toHaveLength(1);
    expect(result.warnings.some((w) => w.kind === 'mcp-name-conflict')).toBe(false);
  });

  it('명시적 type은 httpUrl 폴백 힌트보다 이긴다', async () => {
    const home = await makeTier2Home();
    await writeFile(
      join(home, '.gemini', 'settings.json'),
      JSON.stringify({ mcpServers: { s: { httpUrl: 'https://sse.example.invalid/mcp', type: 'sse' } } }),
      'utf8',
    );
    const out = await geminiAdapter.scan(makeTier2Ctx(home), { kind: 'global' });
    const node = out.nodes.find((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(node?.transport).toBe('sse');
    expect(node?.url).toBe('https://sse.example.invalid/mcp');
  });
});
