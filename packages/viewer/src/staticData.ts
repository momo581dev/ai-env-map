/**
 * 단일 HTML 정적 스냅샷 내장 데이터 로더.
 *
 * `npm run export`로 생성된 HTML에는 `<script id="ai-env-scan-data" type="application/json">`
 * 형태로 ScanResult JSON이 내장된다. 이 요소가 존재하면 정적 모드로 동작한다.
 */
import type { ScanResult } from '@ai-env/schema';

export const STATIC_SCAN_ELEMENT_ID = 'ai-env-scan-data';

/** HTML에 내장된 ScanResult를 읽는다. 정적 스냅샷이 아니거나 파싱에 실패하면 null. */
export function readStaticScanResult(): ScanResult | null {
  if (typeof document === 'undefined') return null;
  const el = document.getElementById(STATIC_SCAN_ELEMENT_ID);
  if (el === null || el.textContent === null) return null;
  try {
    const parsed: unknown = JSON.parse(el.textContent);
    if (typeof parsed !== 'object' || parsed === null) return null;
    return parsed as ScanResult;
  } catch {
    return null;
  }
}

/** 현재 페이지가 정적 HTML 스냅샷 모드인지 반환한다. */
export function isStaticMode(): boolean {
  if (typeof document === 'undefined') return false;
  return document.getElementById(STATIC_SCAN_ELEMENT_ID) !== null;
}
