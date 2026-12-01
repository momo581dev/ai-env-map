import { describe, expect, it } from 'vitest';
import { keyNames, sanitizeArgs, sanitizeUrl } from '../../src/core/redact';

describe('sanitizeArgs', () => {
  it('민감 플래그의 다음 인자를 가린다', () => {
    expect(sanitizeArgs(['--api-key', 'abc'])).toEqual(['--api-key', '<redacted>']);
    expect(sanitizeArgs(['--token', 'xyz', 'extra'])).toEqual(['--token', '<redacted>', 'extra']);
  });

  it('민감 플래그의 = 값도 가린다', () => {
    expect(sanitizeArgs(['--token=xyz'])).toEqual(['--token=<redacted>']);
    expect(sanitizeArgs(['--apikey=q'])).toEqual(['--apikey=<redacted>']);
  });

  it('플래그 이름은 대소문자를 무시하고, 원래 표기는 유지한다', () => {
    expect(sanitizeArgs(['--API-KEY', 'abc'])).toEqual(['--API-KEY', '<redacted>']);
    expect(sanitizeArgs(['--Password=x'])).toEqual(['--Password=<redacted>']);
  });

  it('토큰 접두 단독 값을 가린다', () => {
    expect(sanitizeArgs(['sk-abc123'])).toEqual(['<redacted>']);
    expect(sanitizeArgs(['ghp_abc123', 'gho_def456', 'github_pat_abc', 'xoxb-123', 'AIzaSyX', 'eyJhbGciOi'])).toEqual(
      Array<string>(6).fill('<redacted>'),
    );
  });

  it('32자 이상 고엔트로피 문자열을 가리고, 32자 미만은 그대로 둔다', () => {
    expect(sanitizeArgs(['a'.repeat(32)])).toEqual(['<redacted>']);
    expect(sanitizeArgs(['a'.repeat(31)])).toEqual(['a'.repeat(31)]);
  });

  it('경로와 패키지명은 그대로 둔다', () => {
    expect(sanitizeArgs(['-y', '@scope/pkg', '/path/to/file'])).toEqual(['-y', '@scope/pkg', '/path/to/file']);
    expect(sanitizeArgs(['https://example.com/a.b:c'])).toEqual(['https://example.com/a.b:c']);
  });

  it('민감하지 않은 플래그는 건드리지 않는다', () => {
    expect(sanitizeArgs(['--secret', 'v', '--other', 'w'])).toEqual(['--secret', '<redacted>', '--other', 'w']);
    // 이름 패턴 규칙(리뷰 H1)에서 `--keyboard`는 `key` 키워드를 포함해
    // 과잉 정제된다(허용). 민감 키워드가 없는 플래그는 그대로 둔다.
    expect(sanitizeArgs(['--keyboard=x'])).toEqual(['--keyboard=<redacted>']);
    expect(sanitizeArgs(['--port=8080'])).toEqual(['--port=8080']);
  });
});

describe('sanitizeUrl', () => {
  it('userinfo를 제거하고 query 값을 가린다(키는 유지)', () => {
    const out = sanitizeUrl('https://u:p@h.example/x?token=1&a=2');
    expect(out).toBe('https://h.example/x?token=<redacted>&a=<redacted>');
    expect(out).not.toContain('u:p@');
    expect(out).not.toContain('u@');
    expect(out).not.toContain(':p@');
    expect(out).not.toContain('=1');
    expect(out).not.toContain('=2');
  });

  it('userinfo만 있어도 제거한다', () => {
    expect(sanitizeUrl('https://user@ex.io/y')).toBe('https://ex.io/y');
  });

  it('query가 없는 URL은 그대로 둔다', () => {
    expect(sanitizeUrl('https://h.example/p')).toBe('https://h.example/p');
  });

  it('파싱 실패는 <invalid-url>이다', () => {
    expect(sanitizeUrl('not a url')).toBe('<invalid-url>');
  });
});

describe('keyNames', () => {
  it('평범한 객체의 키 이름을 정렬해 돌려준다', () => {
    expect(keyNames({ beta: 1, alpha: 2 })).toEqual(['alpha', 'beta']);
    expect(keyNames({})).toEqual([]);
  });

  it('객체가 아니면 빈 배열이다', () => {
    expect(keyNames(null)).toEqual([]);
    expect(keyNames(undefined)).toEqual([]);
    expect(keyNames([1, 2])).toEqual([]);
    expect(keyNames('text')).toEqual([]);
    expect(keyNames(42)).toEqual([]);
  });
});
