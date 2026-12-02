/**
 * 플러그인 매니페스트 경로 안전 해석(3b 단계).
 *
 * - 매니페스트의 모든 경로는 플러그인 루트 기준 상대경로다.
 * - 절대경로와 루트 밖으로 나가는 경로(.. 탈출)는 무시한다(설계 3b: 루트 탈출
 *   경로 무시). 파일 접근은 이 결과 경로를 ctx.fs(SafeFs)로만 한다.
 * - 문자열 검사만으로는 통과하는 루트 안 symlink(루트 밖을 가리키는 것)도
 *   무시한다(리뷰 8): 해석 경로와 루트를 ctx.fs(SafeFs)의 realpath로
 *   비교한다. node:fs 직접 사용은 금지다.
 * - `.mcpb`/`.dxt` 번들은 내용을 열지 않는다.
 */
import { isAbsolute, join, relative } from 'node:path';
import type { SafeFs } from '../../core/safe-fs';

/** 읽지 않는 번들 확장자. */
export function isBundlePath(p: string): boolean {
  return p.endsWith('.mcpb') || p.endsWith('.dxt');
}

/** from 안(from 자신 아님)에 to가 있는지(문자열 기준). 탈출이면 false. */
function within(from: string, to: string): boolean {
  const back = relative(from, to);
  return back !== '' && back !== '..' && !back.startsWith(`..${'/'}`) && !isAbsolute(back);
}

/**
 * 플러그인 루트 기준 상대경로를 절대경로로 해석한다.
 * 절대경로·빈 문자열·루트 밖으로 나가는 경로는 undefined(무시, 오류 아님).
 * 루트 안 symlink가 가리키는 대상의 realpath가 루트 realpath 아래가 아니라면
 * 이것도 undefined다. 대상이 없어 realpath를 해석할 수 없으면(루트 포함)
 * 문자열 검사만 통과한 결과를 그대로 돌려준다 — 읽기 단계에서 실패한다.
 */
export async function resolveInPluginRoot(rootAbs: string, rel: string, fs: SafeFs): Promise<string | undefined> {
  if (rel === '' || isAbsolute(rel)) return undefined;
  const abs = join(rootAbs, rel);
  if (!within(rootAbs, abs)) return undefined;
  // 루트 해석 실패(없음·루프 등)면 비교 불가 — 문자열 검사 결과를 유지한다.
  const rootReal = await fs.realpath(rootAbs);
  if (rootReal === null) return abs;
  const absReal = await fs.realpath(abs);
  // 대상 없음(broken symlink 등)도 비교 불가 — 읽기 단계에서 실패한다.
  if (absReal === null) return abs;
  return within(rootReal, absReal) ? abs : undefined;
}
