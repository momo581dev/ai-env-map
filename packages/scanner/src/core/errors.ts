/**
 * 스키마 ErrorCode로의 코드 사상.
 *
 * safe-fs의 FsErrorCode에는 스키마에 없는 코드(예: `ENOTDIR`)가 있다.
 * ScanError로 옮길 때 스키마 밖 코드는 'UNKNOWN'으로 떨어뜨린다.
 * 코드 문자열만 보고 사상하며, 원 메시지에는 접근하지 않는다.
 */
import type { ErrorCode } from '@ai-env/schema';

/** FsErrorCode(또는 임의의 오류 코드 문자열)를 스키마 ErrorCode로 바꾼다. */
export function toScanErrorCode(code: string): ErrorCode {
  switch (code) {
    case 'ENOENT':
    case 'EACCES':
    case 'ELOOP':
    case 'TOO_LARGE':
    case 'DENIED':
    case 'TIMEOUT':
    case 'PARSE':
      return code;
    default:
      // ENOTDIR 등 스키마 밖 코드는 UNKNOWN으로 떨어뜨린다.
      return 'UNKNOWN';
  }
}
