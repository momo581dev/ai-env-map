/**
 * 결합 통합 테스트(8b단계).
 *
 * fixtures/combined 가짜 홈(tmp 사본, 깨진 symlink는 실행 시 생성)을
 * 전역+프로젝트로 스캔해 경고 5종·공유 MCP·지침 복사본 판정·Orca 관계·
 * 플러그인 프로젝트 겹침·counts 재계산·비밀값/임시경로 비노출을 한 번에
 * 검증한다. CLI(`npm run scan`) 종료 코드도 1회 확인한다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runScan } from '@ai-env/scanner';
import type { McpServerNode, PluginNode, ScanResult, ToolNode, Warning } from '@ai-env/schema';
import { makeCombinedHome } from '../helpers/combined-fixture';

const execFileP = promisify(execFile);
// test/integration/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const WARNING_KINDS = ['broken-symlink', 'mcp-name-conflict', 'instruction-copy-mismatch', 'skill-duplicate', 'parse-error'] as const;

describe('결합 통합(combined)', () => {
  let home: string;
  let result: ScanResult;

  beforeAll(async () => {
    home = await makeCombinedHome();
    result = await runScan({
      home,
      project: join(home, 'projects', 'demo'),
      now: () => new Date('2026-01-01T00:00:00Z'),
    });
  });

  it('경고 5종이 각각 1개 이상이다', () => {
    const byKind = new Map<string, Warning[]>();
    for (const w of result.warnings) {
      byKind.set(w.kind, [...(byKind.get(w.kind) ?? []), w]);
    }
    for (const kind of WARNING_KINDS) {
      expect(byKind.get(kind)?.length ?? 0).toBeGreaterThanOrEqual(1);
    }
  });

  it('공유 MCP는 지문 노드 하나에 claude-code·opencode occurrence가 둘 다 있다', () => {
    const shared = result.nodes.find(
      (n): n is McpServerNode =>
        n.kind === 'mcp-server' &&
        n.id.startsWith('mcp:fp:') &&
        n.occurrences.some((o) => o.tool === 'claude-code') &&
        n.occurrences.some((o) => o.tool === 'opencode'),
    );
    expect(shared).toBeDefined();
  });

  it('지침 복사본: Gemini는 contains(경고 없음), Codex는 mismatch(경고)', () => {
    const originals = result.edges.filter((e) => e.kind === 'copiedFrom' && e.to === 'instr:~/.ai/AGENTS.md');
    const status = new Map(originals.map((e) => [e.from, e.detail?.copyStatus]));
    expect(status.get('instr:~/.gemini/GEMINI.md')).toBe('contains');
    expect(status.get('instr:~/.codex/AGENTS.md')).toBe('mismatch');
    const mismatch = result.warnings.find((w) => w.kind === 'instruction-copy-mismatch');
    expect(mismatch?.nodeIds).toEqual(['instr:~/.codex/AGENTS.md', 'instr:~/.ai/AGENTS.md']);
  });

  it('Orca: claude 확정(hook)만 있고 같은 도구·cursor의 possible은 없다', () => {
    const edges = result.edges.filter((e) => e.kind === 'hookedBy' && e.to === 'orch:orca');
    expect(
      edges.some((e) => e.confidence === 'confirmed' && (e.from === 'tool:claude-code' || e.from.startsWith('hook:claude-code:'))),
    ).toBe(true);
    expect(edges.some((e) => e.confidence === 'possible' && e.from === 'tool:claude-code')).toBe(false);
    expect(edges.some((e) => e.from === 'tool:cursor')).toBe(false);
  });

  it('플러그인 p@m은 프로젝트 값(true)으로 덮이고 배지가 둘 다 있다', () => {
    // 리뷰 M6: user 항목과 local 항목이 별도 노드다. user 노드는 전역 occurrence와
    // demo settings.local.json 재발행(M3) occurrence를 함께 가진다.
    const p = result.nodes.find((n): n is PluginNode => n.kind === 'plugin' && n.id === 'plugin:claude-code:user:p@m');
    expect(p?.enabled).toBe(true);
    const badges = p?.occurrences.map((o) => o.badge) ?? [];
    expect(badges).toContain('global');
    expect(badges).toContain('project-local');
    const local = result.nodes.find((n): n is PluginNode => n.kind === 'plugin' && n.id === 'plugin:claude-code:local:p@m');
    expect(local?.occurrences.map((o) => o.badge)).toEqual(['project-local']);
  });

  it('ToolNode counts는 contains 엣지에서 재계산된다', () => {
    const cc = result.nodes.find((n): n is ToolNode => n.kind === 'tool' && n.toolId === 'claude-code');
    const oc = result.nodes.find((n): n is ToolNode => n.kind === 'tool' && n.toolId === 'opencode');
    expect(cc?.counts.skills ?? 0).toBeGreaterThanOrEqual(1);
    expect(oc?.counts.mcp).toBe(2);
  });

  it('비밀값·더미·tmp 홈 절대경로가 결과에 없다', () => {
    const json = JSON.stringify(result);
    expect(json).not.toContain('SECRET_SENTINEL');
    expect(json).not.toContain('dummy');
    expect(json).not.toContain(home);
  });

  it('codex·opencode는 ~/.agents/skills 저장소로 readsFrom 엣지가 있다', () => {
    for (const tool of ['tool:codex', 'tool:opencode']) {
      const edge = result.edges.find((e) => e.kind === 'readsFrom' && e.from === tool && e.to === 'store:~/.agents/skills');
      expect(edge).toBeDefined();
      expect(edge?.detail?.searchPath).toBe('~/.agents/skills');
    }
  });

  it('결과 스냅샷(tmp 경로는 ~로 치환돼 결정적이다)', () => {
    expect(result).toMatchSnapshot();
  });

  it('CLI(npm run scan)도 같은 경고 5종과 함께 종료 코드 0이다', async () => {
    const out = join(repoRoot, 'packages', 'scanner', '.tmp', `cli-${randomUUID()}`, 'scan.json');
    try {
      await execFileP('npm', ['run', 'scan', '--', '--home', home, '--project', join(home, 'projects', 'demo'), '--out', out], {
        cwd: repoRoot,
        timeout: 120_000,
      });
      const parsed = JSON.parse(await readFile(out, 'utf8')) as ScanResult;
      const kinds = new Set(parsed.warnings.map((w) => w.kind));
      for (const kind of WARNING_KINDS) expect(kinds.has(kind)).toBe(true);
    } finally {
      await rm(dirname(out), { recursive: true, force: true });
    }
  });
});
