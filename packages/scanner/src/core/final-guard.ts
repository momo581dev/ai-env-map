/**
 * 최종 안전장치: 결과에 홈 절대경로가 남아 있으면 `~`로 치환한다.
 *
 * 경계 규칙(리뷰 final-guard 보강): 홈(또는 homeReal) 다음 문자가
 * 영숫자·`_`·`-`이면 다른 이름의 일부로 보고 치환하지 않는다. `.`도
 * 그 다음 문자가 영숫자면 이름의 일부(`/Users/ab.backup`), 아니면
 * 문장 부호로 본다. 그래서 `/Users/ab` 뒤가 공백·문장 끝 `.`·`,`·`)`·
 * `'`·`\n`·`\`·`/`·`"`·끝이면 치환하고 `/Users/abc`·`/Users/ab_x`·
 * `/Users/ab.backup`은 치환하지 않는다.
 *
 * 어댑터가 DisplayPath 규약을 어겨도 출력에 홈 절대경로가 새지 않는
 * 마지막 방어선이다.
 */
import type { PathCtx } from './paths';

/** 홈 경로가 pos-1까지 나왔을 때 pos에 있는 문자가 경계인지 판별한다. */
function isBoundary(text: string, pos: number): boolean {
  const next = text[pos];
  if (next === undefined) return true;
  if (/[A-Za-z0-9_-]/u.test(next)) return false;
  if (next === '.') {
    const after = text[pos + 1];
    return after === undefined || !/[A-Za-z0-9]/u.test(after);
  }
  return true;
}

function replaceBounded(text: string, base: string): string {
  if (base.length === 0) return text;
  let out = '';
  let from = 0;
  for (;;) {
    const idx = text.indexOf(base, from);
    if (idx < 0) break;
    if (isBoundary(text, idx + base.length)) {
      out += text.slice(from, idx) + '~';
    } else {
      out += text.slice(from, idx + base.length);
    }
    from = idx + base.length;
  }
  return out + text.slice(from);
}

/**
 * 결과 객체를 JSON으로 직렬화한 뒤 홈 절대경로를 경계 규칙에 맞춰 `~`로
 * 치환하고 다시 파싱해 돌려준다. 직렬화·파싱이 안 되면 원본을 그대로
 * 돌려준다(결과는 이미 직렬화 검증 대상이므로 현실적으로 발생하지 않음).
 */
export function sanitizeResultPaths<T>(result: T, ctx: PathCtx): T {
  const json = JSON.stringify(result);
  if (json === undefined) return result;
  // 길이가 긴 쪽부터 치환한다: `/Users/ab`과 `/Users/abreal`이 겹칠 때
  // 짧은 쪽이 먼저 치환되면 긴 쪽이 깨지기 때문이다.
  const bases = [ctx.homeReal, ctx.home].filter((b) => b.length > 0);
  bases.sort((a, b) => b.length - a.length);
  let safe = json;
  for (const base of bases) {
    safe = replaceBounded(safe, base);
  }
  return JSON.parse(safe) as T;
}
