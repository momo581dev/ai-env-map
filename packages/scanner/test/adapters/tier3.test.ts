/**
 * Tier 3 자동 탐색 테스트(7b단계).
 * fixtures/tier3를 tmp 홈으로 복사해 사용 — 실제 홈은 절대 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { createSafeFs, runScan } from '@ai-env/scanner';
import type { ScanResult, ToolNode } from '@ai-env/schema';
import { makeTier3Home } from './helpers/shared-tier3-fixture';

function toolOf(result: ScanResult, id: string): ToolNode | undefined {
  return result.nodes.find((n) => n.id === id) as ToolNode | undefined;
}

describe('tier3 detectAll(runScan, adapters: [])', () => {
  it('skills/가 있는 dot 디렉터만 Tier 3 도구로 감지(제외 루트·skills 없는 디렉터 제외)', async () => {
    const home = await makeTier3Home();
    const fs = createSafeFs();
    const result = await runScan({ home, adapters: [], fs });

    const toolIds = result.nodes.filter((n) => n.kind === 'tool').map((n) => n.id).sort();
    expect(toolIds).toEqual(['tool:tier3:cline', 'tool:tier3:roo']);
    // kiro는 skills/ 없음, claude·codex은 제외 루트 → 감지 안 됨.
    expect(toolOf(result, 'tool:tier3:kiro')).toBeUndefined();
    expect(toolOf(result, 'tool:tier3:claude')).toBeUndefined();
    expect(toolOf(result, 'tool:tier3:codex')).toBeUndefined();

    const cline = toolOf(result, 'tool:tier3:cline');
    expect(cline).toMatchObject({
      name: 'cline',
      tier: 3,
      status: 'installed',
      roots: ['~/.cline'],
    });
    expect(cline?.counts).toEqual({ skills: 2 });
    expect(toolOf(result, 'tool:tier3:roo')?.counts).toEqual({ skills: 0 });
    expect(result.stats.tools).toEqual({ installed: 2, notInstalled: 0, error: 0 });

    // 개별 skill 노드는 만들지 않는다.
    expect(result.nodes.some((n) => n.kind === 'skill')).toBe(false);
    expect(result.errors).toEqual([]);
  });

  it('SKILL.md 외 파일은 열지 않고 내용도 결과에 남기지 않는다', async () => {
    const home = await makeTier3Home();
    const fs = createSafeFs();
    const result = await runScan({ home, adapters: [], fs });

    expect(fs.accessLog.some((p) => p.endsWith('secret.txt'))).toBe(false);
    expect(JSON.stringify(result)).not.toContain('SECRET_SENTINEL_T3');
    // SKILL.md 본문도 저장하지 않는다(countSkills는 lstat만 사용).
    expect(JSON.stringify(result)).not.toContain('픽스처용 tier3 skill a');
  });
});
