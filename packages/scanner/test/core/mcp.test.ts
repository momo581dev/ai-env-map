import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import type { RawMcpDecl } from '../../src/core/mcp';
import { buildMcpDecl, mcpFingerprint } from '../../src/core/mcp';
import { mcpDeclId } from '../../src/core/ids';
import type { ScanContext } from '../../src/context';
import { createSafeFs } from '../../src/core/safe-fs';

const HOME = '/Users/scanner-test';
const HOME_REAL = '/Users/real-scanner-test';

const ctx: ScanContext = {
  home: HOME,
  homeReal: HOME_REAL,
  fs: createSafeFs(),
  now: () => new Date('2026-01-01T00:00:00Z'),
};

describe('mcpFingerprint', () => {
  const declId = { owner: 'claude-code' as const, scope: 'global' as const, name: 'ctx7' };
  it('같은 입력이면 항상 같은 16자 hex 지문을 돌려준다', () => {
    const a = mcpFingerprint({ command: 'npx', args: ['-y', 'pkg'] }, ctx, declId);
    const b = mcpFingerprint({ command: 'npx', args: ['-y', 'pkg'] }, ctx, declId);
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
  });

  it('args가 다르면 지문이 다르다', () => {
    const a = mcpFingerprint({ command: 'npx', args: ['-y', 'pkg'] }, ctx, declId);
    const b = mcpFingerprint({ command: 'npx', args: ['-y', 'other'] }, ctx, declId);
    expect(a).not.toBe(b);
  });

  it('정제 전 값이 지문에 반영된다(토큰 값이 다르면 지문이 다르다)', () => {
    const a = mcpFingerprint({ command: 'srv', args: ['--token', 'AAAA1111BBBB2222CCCC3333DDDD4444'] }, ctx, declId);
    const b = mcpFingerprint({ command: 'srv', args: ['--token', 'EEEE1111BBBB2222CCCC3333DDDD4444'] }, ctx, declId);
    expect(a).not.toBe(b);
  });

  it('url 지문은 쿼리와 userinfo를 무시하고 host 대소문자를 통일한다', () => {
    const base = mcpFingerprint({ url: 'https://h.example/mcp' }, ctx, declId);
    expect(mcpFingerprint({ url: 'https://h.example/mcp?k=1' }, ctx, declId)).toBe(base);
    expect(mcpFingerprint({ url: 'https://u:p@h.example/mcp?k=SECRET' }, ctx, declId)).toBe(base);
    expect(mcpFingerprint({ url: 'https://H.example/mcp' }, ctx, declId)).toBe(base);
    expect(mcpFingerprint({ url: 'https://h.example/other' }, ctx, declId)).not.toBe(base);
  });

  it('stdio 지문의 command는 tildify한 값으로 계산한다', () => {
    const abs = mcpFingerprint({ command: join(HOME, 'bin', 'tool') }, ctx, declId);
    const tilde = mcpFingerprint({ command: '~/bin/tool' }, ctx, declId);
    expect(abs).toBe(tilde);
  });

  it('command와 url이 모두 없으면 선언 식별자가 섞인 결정적 지문을 돌려준다(리뷰 H4)', () => {
    const a = mcpFingerprint({}, ctx, declId);
    expect(a).toBe(mcpFingerprint({}, ctx, declId));
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    // 같은 이름이라도 scope·via가 다르면 지문이 다르다(선언마다 고유).
    expect(mcpFingerprint({}, ctx, { ...declId, scope: 'project' })).not.toBe(a);
    expect(mcpFingerprint({}, ctx, { ...declId, via: 'claude-json' })).not.toBe(a);
  });
});

function rawDecl(overrides: Partial<RawMcpDecl>): RawMcpDecl {
  return {
    owner: 'claude-code',
    scope: 'global',
    badge: 'global',
    name: 'ctx7',
    file: join(HOME, '.claude.json'),
    keyPath: 'mcpServers.ctx7',
    ...overrides,
  };
}

describe('buildMcpDecl', () => {
  it('command 배열은 [0]이 command, 나머지는 args 앞에 붙는다', () => {
    const node = buildMcpDecl(rawDecl({ command: ['npx', '-y', 'pkg'] }), ctx);
    expect(node.command).toBe('npx');
    expect(node.args).toEqual(['-y', 'pkg']);
    expect(node.transport).toBe('stdio');
    expect(node.id).toBe(mcpDeclId('claude-code', 'global', undefined, 'ctx7'));
  });

  it('command 배열과 args가 함께 있으면 args가 뒤에 붙는다', () => {
    const node = buildMcpDecl(rawDecl({ command: ['npx', '-y', 'pkg'], args: ['--token', 'SECRET_SENTINEL_ARG'] }), ctx);
    expect(node.args).toEqual(['-y', 'pkg', '--token', '<redacted>']);
  });

  it('env·headers는 키 이름만 남기고 값은 어디에도 저장하지 않는다', () => {
    const node = buildMcpDecl(
      rawDecl({
        command: ['srv'],
        env: { API_KEY: 'dummy' },
        headers: { Authorization: 'SECRET_SENTINEL_HDR' },
      }),
      ctx,
    );
    expect(node.envKeys).toEqual(['API_KEY']);
    expect(node.headerKeys).toEqual(['Authorization']);
    const json = JSON.stringify(node);
    expect(json).not.toContain('dummy');
    expect(json).not.toContain('SECRET_SENTINEL');
  });

  it('표시용 args는 정제하고 url은 userinfo·쿼리값을 가린다', () => {
    const node = buildMcpDecl(
      rawDecl({
        url: 'https://u:SECRET_SENTINEL_URL@h.example/mcp?k=SECRET_SENTINEL_Q',
        env: { API_KEY: 'dummy' },
        headers: { Authorization: 'SECRET_SENTINEL_HDR' },
        args: ['--token', 'SECRET_SENTINEL_ARG'],
      }),
      ctx,
    );
    expect(node.transport).toBe('http');
    expect(node.url).toBe('https://h.example/mcp?k=<redacted>');
    const json = JSON.stringify(node);
    expect(json).not.toContain('dummy');
    expect(json).not.toContain('SECRET_SENTINEL');
    expect(node.envKeys).toEqual(['API_KEY']);
    expect(node.headerKeys).toEqual(['Authorization']);
  });

  it('지문은 정제 전 값으로 계산되어 토큰 값에 따라 달라진다', () => {
    const a = buildMcpDecl(rawDecl({ command: 'srv', args: ['--token', 'SECRET_SENTINEL_ARG'] }), ctx);
    const b = buildMcpDecl(rawDecl({ command: 'srv', args: ['--token', 'OTHER_SENTINEL_VALUE'] }), ctx);
    expect(a.fingerprint).not.toBe(b.fingerprint);
    expect(a.args).toEqual(['--token', '<redacted>']);
  });

  it('transportHint가 sse면 transport는 sse다', () => {
    const node = buildMcpDecl(rawDecl({ url: 'https://h.example/sse', transportHint: 'sse' }), ctx);
    expect(node.transport).toBe('sse');
  });

  it('command와 url이 모두 없으면 unknown이다', () => {
    const node = buildMcpDecl(rawDecl({}), ctx);
    expect(node.transport).toBe('unknown');
    expect(node.fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it('occurrence와 evidence에 경로·줄·키 경로를 남긴다(홈은 ~/... 로)', () => {
    const node = buildMcpDecl(
      rawDecl({ command: 'srv', line: 12, via: '~/dev/app', file: join(HOME, '.claude.json') }),
      ctx,
    );
    const occ = node.occurrences[0];
    expect(occ?.path.path).toBe('~/.claude.json');
    expect(occ?.via).toBe('~/dev/app');
    expect(occ?.evidence[0]).toEqual({ file: '~/.claude.json', line: 12, keyPath: 'mcpServers.ctx7' });
  });
});
