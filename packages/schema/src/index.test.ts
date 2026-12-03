import { describe, expect, it } from 'vitest';
import {
  EDGE_KINDS,
  NODE_KINDS,
  WARNING_KINDS,
  edgeId,
  isNodeKind,
  type EdgeKind,
  type NodeKind,
  type WarningKind,
} from './index';

describe('isNodeKind', () => {
  it('NODE_KINDS의 모든 값을 참으로 판별한다', () => {
    for (const kind of NODE_KINDS) {
      expect(isNodeKind(kind)).toBe(true);
    }
  });

  it('대표적인 NodeKind 값을 참으로 판별한다', () => {
    expect(isNodeKind('tool')).toBe(true);
    expect(isNodeKind('mcp-server')).toBe(true);
    expect(isNodeKind('shared-store')).toBe(true);
  });

  it('NodeKind가 아닌 값을 거짓으로 판별한다', () => {
    expect(isNodeKind('Tool')).toBe(false);
    expect(isNodeKind('tools')).toBe(false);
    expect(isNodeKind('')).toBe(false);
    expect(isNodeKind('mcp_server')).toBe(false);
  });

  it('문자열이 아닌 타입은 거짓으로 판별한다', () => {
    expect(isNodeKind(undefined)).toBe(false);
    expect(isNodeKind(null)).toBe(false);
    expect(isNodeKind(42)).toBe(false);
    expect(isNodeKind({ kind: 'tool' })).toBe(false);
    expect(isNodeKind(['tool'])).toBe(false);
  });
});

describe('edgeId', () => {
  it('결정적이다: 같은 입력이면 항상 같은 값', () => {
    const a = edgeId('linksTo', 'tool:claude-code', 'skill:~/.agents/skills/find-skills');
    const b = edgeId('linksTo', 'tool:claude-code', 'skill:~/.agents/skills/find-skills');
    expect(a).toBe(b);
  });

  it('`${kind}:${from}->${to}` 형태를 만든다', () => {
    expect(edgeId('contains', 'tool:claude-code', 'skill:~/.claude/skills/foo')).toBe(
      'contains:tool:claude-code->skill:~/.claude/skills/foo',
    );
  });

  it('구분적이다: kind가 다르면 ID가 다르다', () => {
    const kinds: EdgeKind[] = ['linksTo', 'references', 'copiedFrom'];
    const ids = kinds.map((kind) => edgeId(kind, 'a', 'b'));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('구분적이다: from과 to를 바꾸면 ID가 다르다(방향)', () => {
    expect(edgeId('copiedFrom', 'instr:~/a/AGENTS.md', 'instr:~/.ai/AGENTS.md')).not.toBe(
      edgeId('copiedFrom', 'instr:~/.ai/AGENTS.md', 'instr:~/a/AGENTS.md'),
    );
  });
});

describe('종류 상수 배열', () => {
  it('NODE_KINDS는 10종이고 중복이 없다', () => {
    expect(NODE_KINDS).toHaveLength(10);
    expect(new Set(NODE_KINDS).size).toBe(NODE_KINDS.length);
  });

  it('EDGE_KINDS는 8종이고 중복이 없다', () => {
    expect(EDGE_KINDS).toHaveLength(8);
    expect(new Set(EDGE_KINDS).size).toBe(EDGE_KINDS.length);
  });

  it('WARNING_KINDS는 5종이고 중복이 없다', () => {
    expect(WARNING_KINDS).toHaveLength(5);
    expect(new Set(WARNING_KINDS).size).toBe(WARNING_KINDS.length);
  });

  it('상수 배열이 타입 유니온과 정확히 일치한다', () => {
    // 타입은 상수에서 파생되므로, 명시적으로 적어 둔 유니온과 상호 대입 가능성으로 검증한다.
    const nodeKinds: readonly NodeKind[] = NODE_KINDS;
    const edgeKinds: readonly EdgeKind[] = EDGE_KINDS;
    const warningKinds: readonly WarningKind[] = WARNING_KINDS;

    const nodeUnion: readonly [
      'tool',
      'orchestrator',
      'shared-store',
      'subagent',
      'skill',
      'mcp-server',
      'plugin',
      'hook-group',
      'instruction',
      'model-provider',
    ] = NODE_KINDS;
    const edgeUnion: readonly [
      'contains',
      'providedBy',
      'linksTo',
      'references',
      'copiedFrom',
      'hookedBy',
      'invokes',
      'readsFrom',
    ] = EDGE_KINDS;
    const warningUnion: readonly [
      'broken-symlink',
      'mcp-name-conflict',
      'instruction-copy-mismatch',
      'skill-duplicate',
      'parse-error',
    ] = WARNING_KINDS;

    expect(nodeKinds).toHaveLength(nodeUnion.length);
    expect(edgeKinds).toHaveLength(edgeUnion.length);
    expect(warningKinds).toHaveLength(warningUnion.length);
    expect([...NODE_KINDS].sort()).toEqual([...nodeUnion].sort());
    expect([...EDGE_KINDS].sort()).toEqual([...edgeUnion].sort());
    expect([...WARNING_KINDS].sort()).toEqual([...warningUnion].sort());
  });
});
