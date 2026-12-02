/**
 * "공유 링크 도구 묶기" 토글 저장(10단계 보강).
 *
 * 토글 상태는 localStorage에 기억하며(기본 켬), 접근은 try/catch로 감싸
 * 실패해도(프라이빗 모드·용량 초과 등) 기본값으로 동작한다.
 */
const STORAGE_KEY = 'ai-env-map:group-tier3-links:v1';

/** 저장된 토글 값을 읽는다. 없거나 깨졌으면 기본값(true). */
export function loadGroupTier3Links(): boolean {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

/** 토글 값을 저장한다. 실패는 무시한다. */
export function saveGroupTier3Links(value: boolean): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
  } catch {
    // 저장 실패해도 현재 세션에서는 동작한다.
  }
}
