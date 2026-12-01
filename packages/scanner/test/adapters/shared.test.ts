/**
 * 공유 저장소 스캐너 테스트(7b단계).
 * fixtures/shared를 tmp 홈으로 복사해 사용 — 실제 홈은 절대 읽지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runScan } from '@ai-env/scanner';
import type { InstructionNode, ScanResult, SharedStoreNode, SkillNode } from '@ai-env/schema';
import { makeSharedHome } from './helpers/shared-tier3-fixture';

function pick<T>(result: ScanResult, id: string): T {
  const node = result.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`노드 없음: ${id}`);
  return node as T;
}

describe('scanShared(runScan, adapters: [])', () => {
  it('skills·instructions 저장소 2개, skill 2개(badge shared), lock은 화이트리스트만', async () => {
    const home = await makeSharedHome();
    const result = await runScan({ home, adapters: [] });

    // store 2개: ~/.agents/skills(skills) + ~/.ai(instructions).
    expect(result.nodes.filter((n) => n.kind === 'shared-store').map((n) => n.id)).toEqual([
      'store:~/.agents/skills',
      'store:~/.ai',
    ]);
    const skillsStore = pick<SharedStoreNode>(result, 'store:~/.agents/skills');
    expect(skillsStore).toMatchObject({ storeKind: 'skills', name: '공유 skill 저장소' });
    expect(skillsStore.lockfile?.path).toBe('~/.agents/.skill-lock.json');
    expect(pick<SharedStoreNode>(result, 'store:~/.ai')).toMatchObject({
      storeKind: 'instructions',
      name: '공유 지침',
    });
    // ~/.ai/skills 픽스처 없음 → 두 번째 skills 저장소 없음.
    expect(result.nodes.some((n) => n.id === 'store:~/.ai/skills')).toBe(false);

    // skill 2개, 모두 badge 'shared'.
    const skillNodes = result.nodes.filter((n) => n.kind === 'skill') as SkillNode[];
    expect(skillNodes.map((n) => n.id)).toEqual([
      'skill:~/.agents/skills/find-skills',
      'skill:~/.agents/skills/grill-me',
    ]);
    for (const s of skillNodes) {
      expect(s.occurrences).toHaveLength(1);
      expect(s.occurrences[0]).toMatchObject({ tool: 'shared', scope: 'global', badge: 'shared' });
    }

    // lock: source·sourceType·sourceUrl(정제)·updatedAt만, 나머지 키는 없음.
    const grill = pick<SkillNode>(result, 'skill:~/.agents/skills/grill-me');
    expect(grill.lock).toEqual({
      source: 'github',
      sourceType: 'github',
      sourceUrl: 'https://github.example.invalid/x?t=%3Credacted%3E',
      updatedAt: '2026-01-01',
    });
    expect(grill.lock?.sourceUrl).not.toContain('@');
    expect(pick<SkillNode>(result, 'skill:~/.agents/skills/find-skills').lock).toBeUndefined();

    // instruction: 본문 필드 자체가 없음(sha256만).
    const instr = pick<InstructionNode>(result, 'instr:~/.ai/AGENTS.md');
    expect(instr.role).toBe('agents-md');

    expect(result.edges.map((e) => e.id).sort()).toEqual([
      'contains:store:~/.agents/skills->skill:~/.agents/skills/find-skills',
      'contains:store:~/.agents/skills->skill:~/.agents/skills/grill-me',
      'contains:store:~/.ai->instr:~/.ai/AGENTS.md',
    ]);

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('SECRET_SENTINEL');
  });

  it('깨진 .skill-lock.json → shared PARSE 오류 + parse-error 경고, skill은 유지', async () => {
    const home = await makeSharedHome();
    await writeFile(join(home, '.agents', '.skill-lock.json'), '{', 'utf8');
    const result = await runScan({ home, adapters: [] });

    expect(result.errors).toEqual([
      expect.objectContaining({ adapter: 'shared', code: 'PARSE', path: '~/.agents/.skill-lock.json' }),
    ]);
    expect(result.warnings.map((w) => w.kind)).toEqual(['parse-error']);
    expect(result.nodes.some((n) => n.id === 'skill:~/.agents/skills/grill-me')).toBe(true);
    expect(result.nodes.some((n) => n.id === 'skill:~/.agents/skills/find-skills')).toBe(true);
    expect(pick<SharedStoreNode>(result, 'store:~/.agents/skills').lockfile?.path).toBe(
      '~/.agents/.skill-lock.json',
    );
    expect(JSON.stringify(result)).not.toContain('SECRET_SENTINEL');
  });
});
