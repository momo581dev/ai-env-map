/**
 * 리뷰 보안 묶음 H1 검증: MCP args·command·url의 민감값 정제.
 * 모든 시나리오에서 결과 JSON에 SECRET_SENTINEL이 남지 않아야 한다.
 * 과잉 정제는 허용, 누출은 불허다.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import type { RawMcpDecl } from '../../src/core/mcp';
import { buildMcpDecl } from '../../src/core/mcp';
import type { ScanContext } from '../../src/context';
import { createSafeFs } from '../../src/core/safe-fs';
import { sanitizeArgs, sanitizeCommand, sanitizeUrl } from '../../src/core/redact';

const HOME = '/Users/scanner-test';
const HOME_REAL = '/Users/real-scanner-test';

const ctx: ScanContext = {
  home: HOME,
  homeReal: HOME_REAL,
  fs: createSafeFs(),
  now: () => new Date('2026-01-01T00:00:00Z'),
};

describe('sanitizeArgs: 민감 플래그 이름 패턴(리뷰 H1)', () => {
  it('정상 인자(-y, @scope/pkg, /path/to/file)는 그대로 둔다', () => {
    expect(sanitizeArgs(['-y', '@scope/pkg', '/path/to/file'])).toEqual(['-y', '@scope/pkg', '/path/to/file']);
    expect(sanitizeArgs(['--port', '8080'])).toEqual(['--port', '8080']);
  });

  it('다음 인자를 가리는 민감 플래그(--access-token)를 패턴으로 판정한다', () => {
    expect(sanitizeArgs(['--access-token', 'SECRET_SENTINEL_AT'])).toEqual(['--access-token', '<redacted>']);
  });

  it('민감 플래그의 = 값 형태도 가린다(--github-token=...)', () => {
    expect(sanitizeArgs(['--github-token=SECRET_SENTINEL_GT'])).toEqual(['--github-token=<redacted>']);
  });

  it('단독 NAME=value는 민감 이름이면 값을 가린다(API_KEY=...)', () => {
    expect(sanitizeArgs(['API_KEY=SECRET_SENTINEL_ENVARG', 'node', 's.js'])).toEqual([
      'API_KEY=<redacted>',
      'node',
      's.js',
    ]);
  });

  it('단독 헤더 형태(Name: value)는 민감 이름이면 값만 가린다', () => {
    expect(sanitizeArgs(['Authorization: Bearer SECRET_SENTINEL_BARE'])).toEqual(['Authorization: <redacted>']);
  });

  it('mcp-remote의 --header 값은 통째로 가려진다', () => {
    expect(
      sanitizeArgs(['mcp-remote', 'https://x/mcp', '--header', 'Authorization: Bearer SECRET_SENTINEL_HDRARG']),
    ).toEqual(['mcp-remote', 'https://x/mcp', '--header', '<redacted>']);
  });

  it('args 안의 URL 인자는 sanitizeUrl을 적용한다', () => {
    expect(sanitizeArgs(['https://u:SECRET_SENTINEL_UP@h/x'])).toEqual(['https://h/x']);
  });
});

describe('sanitizeUrl: fragment 제거와 직접 직렬화(리뷰 H1)', () => {
  it('fragment(# 이후)를 제거한다', () => {
    expect(sanitizeUrl('https://x/mcp#token=SECRET_SENTINEL_FRAG')).toBe('https://x/mcp');
  });

  it('쿼리 값을 퍼센트 인코딩 없이 직렬화한다', () => {
    expect(sanitizeUrl('https://x/mcp?k=1&a=2')).toBe('https://x/mcp?k=<redacted>&a=<redacted>');
  });

  it('userinfo·쿼리·fragment를 한 번에 처리한다', () => {
    expect(sanitizeUrl('https://u:SECRET_SENTINEL_UP@h/x?token=SECRET_SENTINEL_Q#frag')).toBe(
      'https://h/x?token=<redacted>',
    );
  });
});

describe('sanitizeCommand(리뷰 H1)', () => {
  it('공백이 있으면 토큰별로 정제해 다시 조인한다', () => {
    expect(sanitizeCommand("sh -c 'TOKEN=SECRET_SENTINEL_CMD run'")).toBe("sh -c 'TOKEN=<redacted> run'");
  });

  it('공백이 없으면 그대로 둔다', () => {
    expect(sanitizeCommand('npx')).toBe('npx');
  });
});

function rawDecl(overrides: Partial<RawMcpDecl>): RawMcpDecl {
  return {
    owner: 'claude-code',
    scope: 'global',
    badge: 'global',
    name: 'review',
    file: join(HOME, '.claude.json'),
    keyPath: 'mcpServers.review',
    ...overrides,
  };
}

describe('buildMcpDecl: 모든 민감값 미저장(리뷰 H1)', () => {
  it('args·command·url의 시나리오 전체에서 SECRET_SENTINEL이 없다', () => {
    const node = buildMcpDecl(
      rawDecl({
        command: ['mcp-remote', 'https://x/mcp', '--header', 'Authorization: Bearer SECRET_SENTINEL_HDRARG'],
        args: [
          'API_KEY=SECRET_SENTINEL_ENVARG',
          '--access-token',
          'SECRET_SENTINEL_AT',
          '--github-token=SECRET_SENTINEL_GT',
          'Authorization: Bearer SECRET_SENTINEL_BARE',
          'https://u:SECRET_SENTINEL_UP@h/x',
        ],
        url: 'https://x/mcp#token=SECRET_SENTINEL_FRAG',
      }),
      ctx,
    );
    const json = JSON.stringify(node);
    expect(json).not.toContain('SECRET_SENTINEL');
  });

  it('표시용 command는 sanitizeCommand를 거치고, 지문은 정제 전 값으로 계산된다', () => {
    const a = buildMcpDecl(rawDecl({ command: "sh -c 'TOKEN=SECRET_SENTINEL_CMD run'" }), ctx);
    const b = buildMcpDecl(rawDecl({ command: "sh -c 'TOKEN=OTHER_SENTINEL_CMD run'" }), ctx);
    expect(a.command).toBe("sh -c 'TOKEN=<redacted> run'");
    expect(a.fingerprint).not.toBe(b.fingerprint);
    expect(JSON.stringify(a)).not.toContain('SECRET_SENTINEL');
  });
});
