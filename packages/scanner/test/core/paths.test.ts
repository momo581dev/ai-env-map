import { describe, expect, it } from 'vitest';
import { expandTilde, tildify } from '../../src/core/paths';

const HOME = '/Users/test';
const HOME_REAL = '/Users/real-test';

describe('tildify', () => {
  it('home 자체는 ~가 된다', () => {
    expect(tildify(HOME, HOME, HOME_REAL)).toBe('~');
    expect(tildify(HOME_REAL, HOME, HOME_REAL)).toBe('~');
  });

  it('home 하위 경로는 ~/...로 치환된다', () => {
    expect(tildify(`${HOME}/.claude/settings.json`, HOME, HOME_REAL)).toBe('~/.claude/settings.json');
    expect(tildify(`${HOME}/dev/app`, HOME, HOME_REAL)).toBe('~/dev/app');
  });

  it('homeReal 접두어도 ~/...로 치환된다', () => {
    expect(tildify(`${HOME_REAL}/proj`, HOME, HOME_REAL)).toBe('~/proj');
  });

  it('경계: /Users/test는 /Users/testt를 치환하지 않는다', () => {
    expect(tildify('/Users/testt', HOME, HOME_REAL)).toBe('/Users/testt');
    expect(tildify('/Users/testt/x', HOME, HOME_REAL)).toBe('/Users/testt/x');
  });

  it('home이 아닌 경로는 그대로 돌려준다', () => {
    expect(tildify('/opt/homebrew/bin', HOME, HOME_REAL)).toBe('/opt/homebrew/bin');
    expect(tildify('~/rel', HOME, HOME_REAL)).toBe('~/rel');
  });
});

describe('expandTilde', () => {
  it('~와 ~/...를 home으로 되돌린다', () => {
    expect(expandTilde('~', HOME)).toBe(HOME);
    expect(expandTilde('~/x/y', HOME)).toBe(`${HOME}/x/y`);
  });

  it('티드가 아닌 경로는 그대로 돌려준다', () => {
    expect(expandTilde('/abs/path', HOME)).toBe('/abs/path');
    expect(expandTilde('rel/path', HOME)).toBe('rel/path');
    expect(expandTilde('~other/x', HOME)).toBe('~other/x');
    expect(expandTilde('~-x', HOME)).toBe('~-x');
  });
});
