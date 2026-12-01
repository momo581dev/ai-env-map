/**
 * 리뷰 H3·M4 emitter 테스트.
 *
 * - H3: 같은 id·같은 kind인데 핵심 식별 필드(hook-group: matcher·managedBy,
 *   mcp-server: fingerprint)가 다르면 collisions()에 그 id가 나온다.
 *   정상 병합은 collisions()가 빈 배열이다. 출력 형식은 바뀌지 않는다.
 * - M4: 병합 시 기존 노드에 undefined인 선택 필드를 새 노드 값으로 채우고,
 *   이미 값이 있으면 먼저 값을 유지한다. 어느 순서로 넣어도 같은 결과다.
 */
import { describe, expect, it } from 'vitest';
import type { AnyNode, HookGroupNode, McpServerNode, Occurrence, SkillNode } from '@ai-env/schema';
import { createEmitter } from '../../src/core/emitter';

function occ(tool: string, path: string): Occurrence {
  return {
    tool: tool as Occurrence['tool'],
    scope: 'global',
    badge: 'global',
    path: { path, isSymlink: false },
    evidence: [{ file: path }],
  };
}

function hook(id: string, matcher: string | undefined, managedBy: HookGroupNode['managedBy']): HookGroupNode {
  return {
    id, kind: 'hook-group', name: 'E', owner: 'claude-code', event: 'E',
    ...(matcher !== undefined ? { matcher } : {}),
    managedBy, handlerCount: 0, handlerTypes: [],
    occurrences: [occ('claude-code', `~/${id}`)], warningIds: [],
  };
}

function mcp(id: string, fingerprint: string): McpServerNode {
  return {
    id, kind: 'mcp-server', name: 'n', transport: 'stdio', fingerprint,
    envKeys: [], headerKeys: [], aliases: [],
    occurrences: [occ('claude-code', `~/${id}`)], warningIds: [],
  };
}

function skill(lock?: SkillNode['lock']): SkillNode {
  return {
    id: 'skill:~/.agents/skills/s1', kind: 'skill', name: 's1',
    realPath: '~/.agents/skills/s1', dirName: 's1', hidden: false,
    ...(lock !== undefined ? { lock } : {}),
    occurrences: [occ('claude-code', '~/.claude/skills/s1')], warningIds: [],
  };
}

describe('emitter collisions(리뷰 H3)', () => {
  it('hook-group은 matcher·managedBy가 다르면 충돌 id를 노출한다', () => {
    const em = createEmitter();
    em.addNode(hook('hook:a:-:E:0', 'Bash', 'user'));
    em.addNode(hook('hook:a:-:E:0', 'Bash', 'orca'));
    expect(em.collisions()).toEqual(['hook:a:-:E:0']);
    expect(em.output().nodes).toHaveLength(1);
  });

  it('mcp-server는 fingerprint가 다르면 충돌 id를 노출한다', () => {
    const em = createEmitter();
    em.addNode(mcp('mcpdecl:x', 'fp1'));
    em.addNode(mcp('mcpdecl:x', 'fp2'));
    expect(em.collisions()).toEqual(['mcpdecl:x']);
  });

  it('핵심 필드가 같은 정상 병합이면 충돌 없이 빈 배열이다', () => {
    const em = createEmitter();
    em.addNode(hook('hook:a:-:E:0', 'Bash', 'user'));
    em.addNode(hook('hook:a:-:E:0', 'Bash', 'user'));
    em.addNode(mcp('mcpdecl:x', 'fp1'));
    em.addNode(mcp('mcpdecl:x', 'fp1'));
    expect(em.collisions()).toEqual([]);
    expect(em.output().nodes).toHaveLength(2);
  });
});

describe('병합 시 선택 필드 채우기(리뷰 M4)', () => {
  it('없던 lock·description을 나중 노드로 채운다', () => {
    const lock = { source: 'github', sourceType: 'github' };
    const em = createEmitter();
    em.addNode(skill());
    em.addNode({ ...skill(lock), description: '설명' });
    const out = em.output().nodes[0] as SkillNode;
    expect(out.lock).toEqual(lock);
    expect(out.description).toBe('설명');
    expect(out.name).toBe('s1'); // 먼저 들어온 값 유지
  });

  it('역순으로 넣어도 같은 결과다(이미 값이 있으면 먼저 값 유지)', () => {
    const lock = { source: 'github', sourceType: 'github' };
    const em = createEmitter();
    em.addNode({ ...skill(lock), description: '설명' });
    em.addNode(skill());
    const out = em.output().nodes[0] as SkillNode;
    expect(out.lock).toEqual(lock);
    expect(out.description).toBe('설명');
    expect(out.occurrences).toHaveLength(1);
  });

  it('정의된 배열 필드는 유지하고, 없던 선택 필드는 채운다', () => {
    const em = createEmitter();
    em.addNode(mcp('mcpdecl:x', 'fp1'));
    em.addNode({ ...mcp('mcpdecl:x', 'fp1'), envKeys: ['NEW_KEY'], url: 'https://new.example.invalid' });
    const out = em.output().nodes[0] as McpServerNode;
    // envKeys는 먼저 값(빈 배열)이 있어 유지된다.
    expect(out.envKeys).toEqual([]);
    // url은 기존에 없던 선택 필드라 새 값으로 채워진다(M4).
    expect(out.url).toBe('https://new.example.invalid');
  });
});

describe('전체 노드 타입 회귀', () => {
  it('같은 kind의 다른 노드는 충돌 판정 대상이 아니다', () => {
    const em = createEmitter();
    const nodes: AnyNode[] = [skill(), mcp('a', 'fp1'), mcp('b', 'fp2'), hook('h1', undefined, 'user')];
    for (const n of nodes) em.addNode(n);
    expect(em.collisions()).toEqual([]);
  });
});
