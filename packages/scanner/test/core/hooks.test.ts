import { describe, expect, it } from 'vitest';
import { classifyHookManager, detectOrcaHookRef } from '../../src/core/hooks';

describe('classifyHookManager', () => {
  it('KMUX 마커가 있으면 kmux다', () => {
    expect(classifyHookManager('KMUX_MANAGED_POST_TOOL_USE_HOOK')).toBe('kmux');
  });

  it('USAGE_BAR 마커가 있으면 usage-bar다', () => {
    expect(classifyHookManager('USAGE_BAR_MANAGED_STATUS_HOOK')).toBe('usage-bar');
  });

  it('Orca 마커가 있으면 orca다', () => {
    expect(classifyHookManager('ORCA_AGENT_HOOK_REVIEW')).toBe('orca');
    expect(classifyHookManager('/Users/x/.orca/agent-hooks/foo-hook.sh')).toBe('orca');
  });

  it('마커가 없으면 user다', () => {
    expect(classifyHookManager('echo done')).toBe('user');
  });
});

describe('detectOrcaHookRef', () => {
  it('ORCA_AGENT_HOOK_ 접두가 있으면 참이다', () => {
    expect(detectOrcaHookRef('ORCA_AGENT_HOOK_SETUP')).toBe(true);
  });

  it('.orca/agent-hooks 경로가 있으면 참이다', () => {
    expect(detectOrcaHookRef('sh ~/.orca/agent-hooks/x-hook.sh')).toBe(true);
  });

  it('그 외는 거짓이다', () => {
    expect(detectOrcaHookRef('KMUX_MANAGED_X')).toBe(false);
    expect(detectOrcaHookRef('echo hi')).toBe(false);
  });
});
