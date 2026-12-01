/**
 * SafeFs의 realpath 기능(safe-fs.ts에서 분리, 150줄 규칙).
 *
 * - 경로 전체(symlink 체인 포함)를 해석한 절대경로를 돌려준다.
 * - 내용은 읽지 않고 경로 해석만 한다. accessLog에 기록하지 않는다.
 * - 실패(없음·루프·권한 등)하면 null이다.
 */
import { realpath as nodeRealpath } from 'node:fs/promises';

/** 경로 전체 해석. 실패 시 null(리뷰 묶음 1 후속). */
export async function realpathOrNull(p: string): Promise<string | null> {
  try {
    return await nodeRealpath(p);
  } catch {
    return null;
  }
}
