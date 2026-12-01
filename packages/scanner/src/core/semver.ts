/**
 * 최소 semver 비교(의존성 추가 금지에 따른 자체 구현). codex 플러그인 캐시
 * 버전 디렉터리처럼 `1.10.0`과 `1.9.0`의 사전순·semver순이 어긋나는 경우를
 * 바로잡는다. `compareVersions(a, b)`는 a<b면 음수, 같으면 0, a>b면 양수다.
 *
 * - `v` 접두를 하나 제거하고 점으로 나눈 숫자 세그먼트를 비교한다.
 *   세그먼트 개수가 달라도 남은 쪽은 0으로 본다(1.0 == 1.0.0).
 * - 같은 숫자면 프리릴리스(`-` 뒤)가 있는 쪽이 릴리스보다 낮다.
 *   프리릴리스끼리는 문자열 비교다.
 * - 코어에 숫자가 아닌 세그먼트가 있으면 파싱 실패로 본다. 파싱 실패는
 *   파싱 성공보다 정렬에서 뒤에 오고, 둘 다 실패면 문자열 비교다.
 */

/** `1.2.3` 형태의 코어 숫자와 프리릴리스. 파싱 실패는 null. */
interface Parsed {
  numbers: number[];
  pre?: string;
}

/** 버전 문자열에서 코어 숫자 세그먼트와 프리릴리스를 뽑는다. */
function parseVersion(v: string): Parsed | null {
  let s = v.trim();
  if (s.startsWith('v')) s = s.slice(1);
  const dash = s.indexOf('-');
  const core = dash === -1 ? s : s.slice(0, dash);
  const pre = dash === -1 ? undefined : s.slice(dash + 1);
  if (core === '') return null;
  const numbers: number[] = [];
  for (const seg of core.split('.')) {
    if (!/^\d+$/.test(seg)) return null;
    numbers.push(Number(seg));
  }
  return pre === undefined ? { numbers } : { numbers, pre };
}

/** 두 버전을 semver 규칙으로 비교한다. 정렬 콜백으로 바로 쓴다. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (pa === null || pb === null) {
    // 파싱 실패는 뒤로 보낸다. 둘 다 실패면 문자열 비교로 순서를 유지한다.
    if (pa === null && pb === null) return a < b ? -1 : a > b ? 1 : 0;
    return pa === null ? 1 : -1;
  }
  const n = Math.max(pa.numbers.length, pb.numbers.length);
  for (let i = 0; i < n; i += 1) {
    const x = pa.numbers[i] ?? 0;
    const y = pb.numbers[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  if (pa.pre === pb.pre) return 0;
  if (pa.pre === undefined) return 1;
  if (pb.pre === undefined) return -1;
  return pa.pre < pb.pre ? -1 : pa.pre > pb.pre ? 1 : 0;
}
