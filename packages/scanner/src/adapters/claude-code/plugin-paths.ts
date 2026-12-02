/**
 * 플러그인 매니페스트 경로 안전 해석(3b 단계).
 *
 * - 매니페스트의 모든 경로는 플러그인 루트 기준 상대경로다.
 * - 절대경로와 루트 밖으로 나가는 경로(.. 탈출)는 무시한다(설계 3b: 루트 탈출
 *   경로 무시). 파일 접근은 이 결과 경로를 ctx.fs(SafeFs)로만 한다.
 * - `.mcpb`/`.dxt` 번들은 내용을 열지 않는다.
 */
import { isAbsolute, join, relative } from 'node:path';

/** 읽지 않는 번들 확장자. */
export function isBundlePath(p: string): boolean {
  return p.endsWith('.mcpb') || p.endsWith('.dxt');
}

/**
 * 플러그인 루트 기준 상대경로를 절대경로로 해석한다.
 * 절대경로·빈 문자열·루트 자신·루트 밖으로 나가는 경로는 undefined(무시).
 */
export function resolveInPluginRoot(rootAbs: string, rel: string): string | undefined {
  if (rel === '' || isAbsolute(rel)) return undefined;
  const abs = join(rootAbs, rel);
  const back = relative(rootAbs, abs);
  if (back === '' || back === '..' || back.startsWith(`..${'/'}`) || isAbsolute(back)) return undefined;
  return abs;
}
