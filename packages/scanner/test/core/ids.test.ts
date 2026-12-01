import { describe, expect, it } from 'vitest';
import {
  agentNodeId,
  hookNodeId,
  instrNodeId,
  mcpDeclId,
  mcpFpId,
  orchNodeId,
  pluginNodeId,
  providerNodeId,
  skillNodeId,
  storeNodeId,
  toolNodeId,
} from '../../src/core/ids';

describe('결정적 노드 ID 규칙(design.md 4절)', () => {
  it('경로가 없는 ID는 규칙 그대로다', () => {
    expect(toolNodeId('claude-code')).toBe('tool:claude-code');
    expect(orchNodeId()).toBe('orch:orca');
    // 리뷰 M6: installScope가 id에 들어가고, 없으면 '-'다.
    expect(pluginNodeId('claude-code', 'user', 'name@market')).toBe('plugin:claude-code:user:name@market');
    expect(pluginNodeId('opencode', undefined, 'orca-opencode-status.js')).toBe('plugin:opencode:-:orca-opencode-status.js');
    expect(providerNodeId('opencode', 'openai')).toBe('provider:opencode:openai');
  });

  it('DisplayPath가 들어가는 ID는 ~/... 형태를 유지한다', () => {
    expect(storeNodeId('~/skills')).toBe('store:~/skills');
    expect(skillNodeId('~/skills/alpha')).toBe('skill:~/skills/alpha');
    expect(instrNodeId('~/AGENTS.md')).toBe('instr:~/AGENTS.md');
  });

  it('via가 없으면 `-`가 들어간다', () => {
    expect(mcpDeclId('opencode', 'global', undefined, 'context7')).toBe('mcpdecl:opencode:global:-:context7');
    expect(agentNodeId('codex', 'project', undefined, 'reviewer')).toBe('agent:codex:project:-:reviewer');
    expect(hookNodeId('claude-code', 'global', undefined, 'PreToolUse', 0)).toBe('hook:claude-code:global:-:PreToolUse:0');
  });

  it('via가 있으면 그 값이 들어간다', () => {
    expect(mcpDeclId('opencode', 'project', '~/dev/app', 'context7')).toBe('mcpdecl:opencode:project:~/dev/app:context7');
    expect(agentNodeId('codex', 'project', '~/dev/app', 'reviewer')).toBe('agent:codex:project:~/dev/app:reviewer');
    expect(hookNodeId('claude-code', 'project', '~/dev/app', 'Stop', 3)).toBe('hook:claude-code:project:~/dev/app:Stop:3');
  });

  it('같은 입력이면 항상 같은 ID를 돌려준다', () => {
    const a = mcpDeclId('claude-code', 'global', undefined, 'context7');
    const b = mcpDeclId('claude-code', 'global', undefined, 'context7');
    expect(a).toBe(b);
    expect(mcpFpId('0123456789abcdef')).toBe('mcp:fp:0123456789abcdef');
  });
});
