/**
 * 경로 치환 유틸(design.md 6절: 홈 경로는 출력·저장 시 `~`로 치환).
 */

/**
 * 홈 디렉터리(또는 그 realpath)로 시작하는 절대경로를 `~/...`로 치환한다.
 *
 * 경계 조건: home(또는 homeReal)의 다음 문자가 `/`이거나 문자열 끝이어야
 * 치환한다. `/Users/abc`가 `/Users/abcd`를 치환하지 않게 하려는 것.
 * 치환되지 않으면 원문을 그대로 돌려준다.
 */
export function tildify(abs: string, home: string, homeReal: string): string {
  for (const base of [home, homeReal]) {
    if (base.length === 0) continue;
    if (abs === base) return '~';
    if (abs.length > base.length && abs.startsWith(base) && abs[base.length] === '/') {
      return `~${abs.slice(base.length)}`;
    }
  }
  return abs;
}

/** `~/...` 또는 `~`를 홈 경로로 되돌린다. 다른 문자열은 그대로 돌려준다. */
export function expandTilde(p: string, home: string): string {
  if (p === '~') return home;
  if (p.startsWith('~/')) return home + p.slice(1);
  return p;
}

/** 경로 치환에 필요한 컨텍스트의 최소 필드. `ScanContext`와 구조적으로 호환된다. */
export interface PathCtx {
  home: string;
  homeReal: string;
}

/** 절대경로를 `ScanContext` 기준 DisplayPath(`~/...`)로 바꾼다(tildify 위임). */
export function toDisplay(abs: string, ctx: PathCtx): string {
  return tildify(abs, ctx.home, ctx.homeReal);
}
