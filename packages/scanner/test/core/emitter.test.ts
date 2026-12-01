import { describe, expect, it } from 'vitest';
import type { AnyNode, Occurrence } from '@ai-env/schema';
import { createEmitter } from '../../src/core/emitter';
import { warningId } from '../../src/core/emitter';

function occ(tool: string, path: string, via?: string): Occurrence {
  return {
    tool: tool as Occurrence['tool'],
    scope: 'global',
    badge: 'global',
    ...(via !== undefined ? { via } : {}),
    path: { path, isSymlink: false },
    evidence: [{ file: path }],
  };
}

function skillNode(id: string, name: string, occurrences: Occurrence[]): AnyNode {
  return {
    id,
    kind: 'skill',
    name,
    realPath: `~/skills/${id}`,
    dirName: id,
    hidden: false,
    occurrences,
    warningIds: [],
  };
}

describe('노드 병합', () => {
  it('같은 id 노드는 occurrences를 합치고 나머지 필드는 먼저 들어온 값을 유지한다', () => {
    const em = createEmitter();
    em.addNode(skillNode('s1', '첫째', [occ('claude-code', '~/a')]));
    em.addNode(skillNode('s1', '둘째', [occ('opencode', '~/b')]));
    const out = em.output();
    expect(out.nodes).toHaveLength(1);
    expect(out.nodes[0]?.name).toBe('첫째');
    expect(out.nodes[0]?.occurrences).toHaveLength(2);
  });

  it('occurrence는 (tool, scope, badge, via, path.path) 기준으로 중복 제거한다', () => {
    const em = createEmitter();
    em.addNode(skillNode('s1', 'n', [occ('claude-code', '~/a')]));
    em.addNode(skillNode('s1', 'n', [occ('claude-code', '~/a')]));
    em.addNode(skillNode('s1', 'n', [occ('claude-code', '~/a', 'via1'), occ('claude-code', '~/b')]));
    const out = em.output();
    const occurrences = out.nodes[0]?.occurrences ?? [];
    expect(occurrences).toHaveLength(3);
    expect(occurrences.map((o) => `${o.via ?? ''}:${o.path.path}`)).toEqual([':~/a', 'via1:~/a', ':~/b']);
  });

  it('addNode로 넣을 때 occurrence 1개 노드 안의 중복도 제거한다', () => {
    const em = createEmitter();
    em.addNode(skillNode('s1', 'n', [occ('claude-code', '~/a'), occ('claude-code', '~/a')]));
    expect(em.output().nodes[0]?.occurrences).toHaveLength(1);
  });
});

describe('엣지 병합', () => {
  it('같은 id(종류+from+to) 엣지는 evidence만 합친다', () => {
    const em = createEmitter();
    em.addEdge({ kind: 'contains', from: 'a', to: 'b', confidence: 'confirmed', evidence: [{ file: '~/x' }] });
    em.addEdge({ kind: 'contains', from: 'a', to: 'b', confidence: 'inferred', evidence: [{ file: '~/y' }] });
    em.addEdge({ kind: 'contains', from: 'a', to: 'b', confidence: 'inferred', evidence: [{ file: '~/x' }] });
    const out = em.output();
    expect(out.edges).toHaveLength(1);
    const edge = out.edges[0];
    expect(edge?.id).toBe('contains:a->b');
    // confidence 등 나머지 필드는 먼저 들어온 값 유지
    expect(edge?.confidence).toBe('confirmed');
    expect(edge?.evidence.map((e) => e.file)).toEqual(['~/x', '~/y']);
  });

  it('다른 id 엣지는 따로 남는다', () => {
    const em = createEmitter();
    em.addEdge({ kind: 'contains', from: 'a', to: 'b', confidence: 'confirmed', evidence: [] });
    em.addEdge({ kind: 'linksTo', from: 'a', to: 'b', confidence: 'confirmed', evidence: [] });
    expect(em.output().edges).toHaveLength(2);
  });
});

describe('경고 id', () => {
  it('id는 `${kind}:` + 해시 12자 형태다', () => {
    const w = {
      kind: 'broken-symlink' as const,
      severity: 'warning' as const,
      message: '끊어진 symlink',
      nodeIds: ['skill:~/a'],
      evidence: [{ file: '~/a' }],
    };
    expect(warningId(w)).toMatch(/^broken-symlink:[0-9a-f]{12}$/);
  });

  it('같은 id 경고는 한 번만 남긴다', () => {
    const em = createEmitter();
    const w = {
      kind: 'broken-symlink' as const,
      severity: 'warning' as const,
      message: '끊어진 symlink',
      nodeIds: ['skill:~/a'],
      evidence: [{ file: '~/a' }],
    };
    em.warn(w);
    em.warn(w);
    em.warn(w);
    expect(em.output().warnings).toHaveLength(1);
  });

  it('nodeIds 순서가 달라도 같은 id다(정렬 후 해시)', () => {
    const a = warningId({
      kind: 'parse-error',
      severity: 'warning',
      message: 'm',
      nodeIds: ['n1', 'n2'],
      evidence: [{ file: 'f1' }],
    });
    const b = warningId({
      kind: 'parse-error',
      severity: 'warning',
      message: 'm',
      nodeIds: ['n2', 'n1'],
      evidence: [{ file: 'f1' }],
    });
    expect(a).toBe(b);
  });

  it('nodeIds가 다르면 다른 id다', () => {
    const base = { kind: 'parse-error' as const, severity: 'warning' as const, message: 'm', evidence: [{ file: 'f1' }] };
    const a = warningId({ ...base, nodeIds: ['n1'] });
    const b = warningId({ ...base, nodeIds: ['n2'] });
    expect(a).not.toBe(b);
  });

  it('같은 id가 두 번 warn되면 output에 한 번만 들어간다', () => {
    const em = createEmitter();
    const mk = (ids: string[]) => ({
      kind: 'broken-symlink' as const,
      severity: 'warning' as const,
      message: 'm',
      nodeIds: ids,
      evidence: [{ file: '~/a' }],
    });
    em.warn(mk(['n1', 'n2']));
    em.warn(mk(['n2', 'n1']));
    em.warn(mk(['n3']));
    const warnings = em.output().warnings;
    expect(warnings).toHaveLength(2);
    expect(new Set(warnings.map((w) => w.id)).size).toBe(2);
  });
});

describe('오류 수집', () => {
  it('error()로 모은 오류를 output에 돌려준다', () => {
    const em = createEmitter();
    em.error({ adapter: 'codex', reason: '파일을 읽지 못했습니다', code: 'ENOENT' });
    em.error({ adapter: 'codex', reason: '설정 형식이 아니다', code: 'PARSE', line: 3 });
    expect(em.output().errors).toHaveLength(2);
  });
});
