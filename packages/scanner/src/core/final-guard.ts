/**
 * 최종 안전장치: 결과에 홈 절대경로가 남아 있으면 `~`로 치환한다.
 *
 * design.md 6절의 경계 규칙(tildify와 동일)을 JSON 문자열 위에 적용한다:
 * 홈(또는 homeReal) 다음 문자가 `/`이거나 문자열 값의 끝(`"`)일 때만
 * 치환한다. 그래서 home이 `/Users/ab`일 때 `/Users/abc/x`는 바뀌지 않는다.
 *
 * 어댑터가 DisplayPath 규약을 어겨도 출력에 홈 절대경로가 새지 않는
 * 마지막 방어선이다.
 */
import type { PathCtx } from './paths';

function replaceBounded(text: string, base: string): string {
  if (base.length === 0) return text;
  let out = '';
  let from = 0;
  for (;;) {
    const idx = text.indexOf(base, from);
    if (idx < 0) break;
    const next = text[idx + base.length];
    if (next === undefined || next === '/' || next === '"') {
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
