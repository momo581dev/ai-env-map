/**
 * 드래그 위치 저장(9b 단계, design.md 7절).
 *
 * 노드 ID를 키로 localStorage에 저장·복원한다. 접근은 try/catch로 감싸
 * 실패해도(프라이빗 모드·용량 초과 등) 자동 배치로 동작한다.
 */
const STORAGE_KEY = 'ai-env-map:positions:v1';

export type StoredPositions = Record<string, { x: number; y: number }>;

function isValidPosition(value: unknown): value is { x: number; y: number } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { x?: unknown }).x === 'number' &&
    Number.isFinite((value as { x: number }).x) &&
    typeof (value as { y?: unknown }).y === 'number' &&
    Number.isFinite((value as { y: number }).y)
  );
}

/** 저장된 드래그 위치를 읽는다. 없거나 깨졌으면 빈 객체다. */
export function loadPositions(): StoredPositions {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) return {};
    const out: StoredPositions = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (isValidPosition(value)) out[id] = { x: value.x, y: value.y };
    }
    return out;
  } catch {
    return {};
  }
}

/** 드래그 종료 시 전체 위치를 저장한다. 실패는 무시한다. */
export function savePositions(positions: StoredPositions): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(positions));
  } catch {
    // 저장 실패해도 자동 배치로 동작한다.
  }
}

/** "배치 초기화" 버튼용: 저장된 위치를 모두 지운다. */
export function clearPositions(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 무시한다.
  }
}
