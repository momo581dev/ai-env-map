/**
 * 직전 스캔 결과의 허용 경로 집합 관리(design.md 6절, 리뷰 4).
 *
 * - 스캔이 겹치면 늦게 끝난 옛 스캔이 집합을 덮어써, 최신 스캔에 없는 경로가
 *   열릴 수 있다. 그래서 스캔 시작 순번을 두고, 가장 최근에 시작한 스캔의
 *   결과만 집합을 갱신한다. 옛 스캔이 늦게 끝나면 갱신은 무시된다.
 * - 집합 내용은 open.ts의 extractAllowedPaths(정규화 절대경로)가 만든다.
 */
import { extractAllowedPaths } from './open.ts';

/** 허용 경로 집합 스토어. api-plugin이 스캔·open에서 공유한다. */
export interface AllowedPathsStore {
  /** 스캔을 시작하고 순번을 받는다. */
  begin(): number;
  /** 순번이 최신이면 스캔 결과로 집합을 갱신한다. 옛 스캔 결과는 무시한다. */
  commit(seq: number, result: unknown): void;
  /** 현재 집합. 스캔 전이면 null이다(open.ts에서 409 처리). */
  get(): Set<string> | null;
}

export function createAllowedPathsStore(home: string): AllowedPathsStore {
  let latest = 0;
  let current: Set<string> | null = null;
  return {
    begin: () => ++latest,
    commit(seq, result) {
      if (seq !== latest) return;
      current = extractAllowedPaths(result, home);
    },
    get: () => current,
  };
}
