/**
 * 리뷰 보안 묶음(final-guard 경계 보강) 검증: 홈 경로 다음 문자가
 * 영숫자·`_`·`-`이면 다른 이름의 일부로 보고 치환하지 않는다.
 * `.`은 그 다음 문자가 영숫자가 아니면(문장 끝) 경계다.
 */
import { describe, expect, it } from 'vitest';
import { sanitizeResultPaths } from '../../src/core/final-guard';

const ctx = { home: '/Users/ab', homeReal: '/Users/abreal' };

describe('sanitizeResultPaths 경계 규칙(리뷰 final-guard)', () => {
  it('공백·문장 끝 마침표·괄호 뒤 홈 경로는 치환한다', () => {
    expect(sanitizeResultPaths({ d: '작업 위치 /Users/ab 입니다' }, ctx).d).toBe('작업 위치 ~ 입니다');
    expect(sanitizeResultPaths({ d: '위치는 /Users/ab.' }, ctx).d).toBe('위치는 ~.');
    expect(sanitizeResultPaths({ d: '(/Users/ab)' }, ctx).d).toBe('(~)');
  });

  it('다른 이름의 일부는 치환하지 않는다', () => {
    expect(sanitizeResultPaths({ d: '참조 /Users/abc/x 끝' }, ctx).d).toBe('참조 /Users/abc/x 끝');
    expect(sanitizeResultPaths({ d: '참조 /Users/ab.backup 끝' }, ctx).d).toBe('참조 /Users/ab.backup 끝');
    expect(sanitizeResultPaths({ d: '참조 /Users/ab_x 끝' }, ctx).d).toBe('참조 /Users/ab_x 끝');
    expect(sanitizeResultPaths({ d: '참조 /Users/ab-c 끝' }, ctx).d).toBe('참조 /Users/ab-c 끝');
  });

  it('경계 문자(점·쉼표·인용부호·줄바꿈·슬래시) 뒤에는 치환한다', () => {
    expect(sanitizeResultPaths({ d: '목록: /Users/ab, /Users/abc' }, ctx).d).toBe('목록: ~, /Users/abc');
    expect(sanitizeResultPaths({ d: '둘째 줄 /Users/ab\n다음' }, ctx).d).toBe('둘째 줄 ~\n다음');
    expect(sanitizeResultPaths({ d: '경로 /Users/ab/x 입니다' }, ctx).d).toBe('경로 ~/x 입니다');
    expect(sanitizeResultPaths({ d: `값 '/Users/ab' 끝` }, ctx).d).toBe("값 '~' 끝");
  });

  it('homeReal도 같은 경계 규칙으로 치환하고, home과 겹치는 homeReal은 먼저 치환한다', () => {
    expect(sanitizeResultPaths({ d: '기준 /Users/abreal 이다' }, ctx).d).toBe('기준 ~ 이다');
    expect(sanitizeResultPaths({ d: '겹침 /Users/abreal/x 과 /Users/ab' }, ctx).d).toBe('겹침 ~/x 과 ~');
  });
});
