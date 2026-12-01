/**
 * 표시 전 값 정제(design.md 5절 MCP 동일성 "표시용 args는 정제한다").
 * 민감값은 `<redacted>`로 바꾼다. 원본 값을 반환하지 않는 함수만 가진다.
 */

/** 값이 민감 플래그로 취급되는 인자 이름(대소문자 무시, 완전 일치). */
const SENSITIVE_FLAGS: ReadonlySet<string> = new Set([
  '--token',
  '--api-key',
  '--apikey',
  '--password',
  '--secret',
  '--auth',
  '--key',
]);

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
 * - 민감 플래그(`--token` 등)의 다음 인자, 또는 `=` 뒤 값을 `<redacted>`로 바꾼다.
 * - `sk-`/`ghp_`/`gho_`/`github_pat_`/`xox`/`AIza`/`eyJ`로 시작하는 단독 값을 가린다.
 * - `/`·`\`·`.`·`:` 없이 32자 이상인 `[A-Za-z0-9_-]` 문자열을 가린다.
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
    if (eq > 0) {
      const name = arg.slice(0, eq).toLowerCase();
      if (SENSITIVE_FLAGS.has(name)) {
        out.push(`${arg.slice(0, eq)}=<redacted>`);
        continue;
      }
    }
    if (SENSITIVE_FLAGS.has(arg.toLowerCase())) {
      out.push(arg);
      expectingValue = true;
      continue;
    }
    out.push(isSecretLike(arg) ? '<redacted>' : arg);
  }
  return out;
}

/**
 * URL을 표시용으로 정제한다.
 * - userinfo(user:pass@)를 제거한다.
 * - query 각 값은 `<redacted>`로 바꾼다(키 유지).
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
  for (const key of [...parsed.searchParams.keys()]) {
    parsed.searchParams.set(key, '<redacted>');
  }
  return parsed.toString();
}

/** 평범한 객체면 키 이름을 정렬해 돌려주고, 아니면 빈 배열을 준다. */
export function keyNames(obj: unknown): string[] {
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.keys(obj).sort();
}
