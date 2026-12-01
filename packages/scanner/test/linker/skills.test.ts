/**
 * 링커 교차 판정 ②: skill 중복 경고 테스트.
 *
 * - 같은 표시 이름(dirName 또는 frontmatterName)인데 realPath가 다르면
 *   skill-duplicate 경고 1개.
 * - 같은 realPath는 이미 병합되므로 경고가 없어야 하고, 비교는 대소문자를 구분한다.
 */
import { describe, expect, it } from 'vitest';
import { link } from '@ai-env/scanner';
import type { SafeFs, ScanContext, ScopedOutput } from '@ai-env/scanner';
import type { SkillNode, ToolId } from '@ai-env/schema';

function fakeFs(): SafeFs {
  const denied = { reason: '테스트 스텁에서는 읽지 않는다', code: 'DENIED' as const };
  return {
    async lstat() {
      return null;
    },
    async readText() {
      return { ok: false, error: { ...denied } };
    },
    async readDir() {
      return { ok: false, error: { ...denied } };
    },
    async resolveLink() {
      return { isSymlink: false, broken: false, loop: false };
    },
    async realpath() {
      return null;
    },
    accessLog: [],
  };
}

const ctx: ScanContext = { home: '/fixtures-home/linker-skills', homeReal: '/fixtures-home/linker-skills', fs: fakeFs(), now: () => new Date(0) };

function makeSkill(realPath: string, o: { frontmatterName?: string; tool?: ToolId } = {}): SkillNode {
  const dirName = realPath.split('/').pop() ?? realPath;
  return {
    id: `skill:${realPath}`,
    kind: 'skill',
    name: o.frontmatterName ?? dirName,
    realPath,
    dirName,
    ...(o.frontmatterName !== undefined ? { frontmatterName: o.frontmatterName } : {}),
    hidden: false,
    occurrences: [
      { tool: o.tool ?? 'claude-code', scope: 'global', badge: 'global', path: { path: realPath, isSymlink: false }, evidence: [] },
    ],
    warningIds: [],
  };
}

function out(nodes: SkillNode[]): ScopedOutput {
  return { scope: 'global', output: { nodes, edges: [], warnings: [], errors: [] } };
}

describe('링커 skill 중복', () => {
  it('같은 표시 이름(dirName 또는 frontmatterName)인데 realPath가 다르면 skill-duplicate 경고를 남긴다', async () => {
    const linked = await link(
      [
        out([makeSkill('~/claude-skills/demo'), makeSkill('~/agents/skills/demo', { frontmatterName: 'demo', tool: 'codex' })]),
      ],
      ctx,
    );

    expect(linked.warnings).toHaveLength(1);
    const w = linked.warnings[0];
    expect(w?.kind).toBe('skill-duplicate');
    expect(w?.severity).toBe('warning');
    expect(w?.message).toBe("같은 이름의 skill 'demo'이 서로 다른 위치에 있습니다");
    expect(w?.nodeIds).toEqual(['skill:~/agents/skills/demo', 'skill:~/claude-skills/demo']); // 정렬됨
    expect(w?.evidence.map((e) => e.file)).toEqual(['~/agents/skills/demo', '~/claude-skills/demo']);
  });

  it('같은 realPath는 이미 하나로 병합되므로 경고가 없다', async () => {
    const linked = await link([out([makeSkill('~/skills/demo')]), out([makeSkill('~/skills/demo', { tool: 'codex' })])], ctx);

    expect(linked.nodes).toHaveLength(1);
    expect(linked.warnings).toHaveLength(0);
  });

  it('표시 이름 비교는 대소문자를 구분한다', async () => {
    const linked = await link([out([makeSkill('~/skills/Demo'), makeSkill('~/other/skills/demo')])], ctx);

    expect(linked.warnings).toHaveLength(0);
  });
});
