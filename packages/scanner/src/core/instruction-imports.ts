/**
 * 지침 import 토큰 판정(리뷰 H2).
 *
 * extractClaudeImports가 남길 토큰과 어댑터가 실제로 따라갈 파일을
 * 가린다. URL·패키지(@scope/pkg)·비-`.md` 경로는 저장도 접근도 하지 않는다.
 */
import type { SafeFs } from './safe-fs';

/**
 * 토큰이 import 대상으로 따라갈 로컬 `.md` 경로인지 판정한다.
 *
 * `~/`·`./`·`../`·`/`로 시작하거나 `/`를 포함하는 경로 형태이면서 `://`가
 * 없고 확장자가 `.md`여야 한다. `@scope/pkg` 형태(첫 세그먼트가 패키지
 * 스코프처럼 보이고 확장자가 없는 것)는 `.md` 검사에서 함께 걸러진다.
 * 그 외 토큰은 저장하지 않고 버린다.
 */
export function isImportablePathToken(token: string): boolean {
  if (token.includes('://')) return false;
  if (!isPathToken(token)) return false;
  return token.toLowerCase().endsWith('.md');
}

/** 토큰이 경로로 취급할 만한 형태인지(`.`·`~`로 시작, 또는 `/` 포함). */
function isPathToken(token: string): boolean {
  return token.startsWith('.') || token.startsWith('~') || token.includes('/');
}

/**
 * 어댑터가 import 체인을 실제로 따라갈 대상인지 판정한다(리뷰 H2).
 * lstat(링크 따라가지 않음)으로 정규 파일이고 확장자가 `.md`일 때만 참이다.
 */
export async function canFollowImport(fs: SafeFs, absPath: string): Promise<boolean> {
  if (!absPath.toLowerCase().endsWith('.md')) return false;
  const st = await fs.lstat(absPath);
  return st !== null && !st.isSymlink && st.isFile;
}
