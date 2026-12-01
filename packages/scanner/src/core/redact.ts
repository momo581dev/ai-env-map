/**
 * 표시 전 값 정제(design.md 5절 MCP 동일성 "표시용 args는 정제한다").
 * 민감값은 `<redacted>`로 바꾼다. 원본 값을 반환하지 않는 함수만 가진다.
 *
 * 과잉 정제는 허용하고 누출은 불허한다: 플래그 판정은 완전 일치가 아니라
 * 이름 패턴으로 하고, 헤더 플래그의 값은 통째로 가린다.
 */

/** 민감 키워드. 플래그 이름·`NAME=value` 이름·`Name: value` 헤더 이름에 공통으로 쓴다. */
const SENSITIVE_KEYWORDS = /token|key|secret|passw(?:or)?d|pwd|auth|bearer|credential|cookie|session/i;

/** 민감 플래그 판정(이름 패턴). `-`/`--`로 시작하고 민감 키워드를 이름에 포함하면 민감으로 본다. */
const SENSITIVE_FLAG_RE =
  /^--?[\w.-]*(?:token|key|secret|passw(?:or)?d|pwd|auth|bearer|credential|cookie|session)[\w.-]*$/i;

/** 다음 인자를 통째로 가리는 헤더 플래그(값에 `Name: value` 형태가 온다). */
const HEADER_FLAGS: ReadonlySet<string> = new Set(['--header', '-h', '--headers']);

/** 접두값으로 의심되는 토큰 접두어. */
const TOKEN_PREFIXES: readonly string[] = ['sk-', 'ghp_', 'gho_', 'github_pat_', 'xox', 'AIza', 'eyJ'];

/** 경로를 의심하지 않는 32자 이상 고엔트로피 문자열. */
const HIGH_ENTROPY = /^[A-Za-z0-9_-]{32,}$/;

function isSecretLike(v: string): boolean {
  for (const prefix of TOKEN_PREFIXES) {
    if (v.startsWith(prefix)) return true;
  }
  return HIGH_ENTROPY.test(v);
}

/**
 * args 배열을 표시용으로 정제한다.
 *
 * - 민감 플래그(이름 패턴)의 다음 인자, 또는 `=` 뒤 값을 `<redacted>`로 바꾼다.
 * - `--header`/`-H`/`--headers`의 다음 값(또는 `=` 값)은 통째로 `<redacted>`다.
 * - 단독 `NAME=value`는 NAME이 민감 키워드를 포함하면 `NAME=<redacted>`로
 *   바꾸고, 그 외에는 값이 토큰 접두·고엔트로피 규칙에 걸릴 때 값만 가린다.
 * - 단독 `Name: value` 헤더 형태(콜론+공백)는 Name이 민감 키워드를 포함하면
 *   값만 가린다.
 * - `://`가 든 인자는 sanitizeUrl을 적용한다(플래그=URL이면 값에만).
 * - 나머지는 그대로 둔다(패키지명, 경로 등).
 */
export function sanitizeArgs(args: string[]): string[] {
  const out: string[] = [];
  let expectingValue = false;
  for (const arg of args) {
    if (expectingValue) {
      out.push('<redacted>');
      expectingValue = false;
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq > 0 ? arg.slice(0, eq) : undefined;
    // 헤더 플래그의 `=` 값은 통째로 가린다.
    if (name !== undefined && HEADER_FLAGS.has(name.toLowerCase())) {
      out.push(`${name}=<redacted>`);
      continue;
    }
    // URL 형태 인자: `플래그=URL`이면 값만, 아니면 인자 전체를 정제한다.
    if (arg.includes('://')) {
      if (name !== undefined && /^[\w.-]+$/.test(name)) {
        out.push(`${name}=${sanitizeUrl(arg.slice(eq + 1))}`);
      } else {
        out.push(sanitizeUrl(arg));
      }
      continue;
    }
    // 민감 이름의 `NAME=value`.
    if (name !== undefined && SENSITIVE_KEYWORDS.test(name)) {
      out.push(`${name}=<redacted>`);
      continue;
    }
    // 다음 인자를 가리는 플래그.
    if (HEADER_FLAGS.has(arg.toLowerCase()) || SENSITIVE_FLAG_RE.test(arg)) {
      out.push(arg);
      expectingValue = true;
      continue;
    }
    // 단독 `Name: value` 헤더 형태(콜론+공백).
    const colon = arg.indexOf(': ');
    if (colon > 0 && SENSITIVE_KEYWORDS.test(arg.slice(0, colon))) {
      out.push(`${arg.slice(0, colon)}: <redacted>`);
      continue;
    }
    out.push(isSecretLike(arg) ? '<redacted>' : arg);
  }
  return out;
}

/**
 * URL을 표시용으로 정제한다.
 * - userinfo(user:pass@)를 제거한다.
 * - query 각 값은 `<redacted>`로 바꾼다(키 유지). searchParams가 값을
 *   퍼센트 인코딩하므로 직접 직렬화한다(`?k=<redacted>&a=<redacted>`).
 * - fragment(`#` 이후)는 제거한다.
 * - URL 파싱 실패 시 `<invalid-url>`.
 */
export function sanitizeUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '<invalid-url>';
  }
  parsed.username = '';
  parsed.password = '';
  parsed.hash = '';
  const keys = [...parsed.searchParams.keys()];
  parsed.search = '';
  const base = parsed.toString();
  if (keys.length === 0) return base;
  return `${base}?${keys.map((k) => `${k}=<redacted>`).join('&')}`;
}

/**
 * command 문자열을 표시용으로 정제한다. 공백이 없으면 그대로, 있으면 공백
 * 기준으로 나눠(따옴표는 고려하지 않는 단순 split) 각 토큰에 sanitizeArgs와
 * 같은 규칙을 적용해 다시 조인한다. 지문 계산은 정제 전 값으로 한다.
 */
export function sanitizeCommand(command: string): string {
  if (!/\s/.test(command)) return command;
  return sanitizeArgs(command.split(' ')).join(' ');
}

/** 평범한 객체면 키 이름을 정렬해 돌려주고, 아니면 빈 배열을 준다. */
export function keyNames(obj: unknown): string[] {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.keys(obj).sort();
}
