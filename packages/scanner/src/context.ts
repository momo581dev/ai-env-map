/**
 * 스캔 실행 컨텍스트와 어댑터 출력 단위.
 *
 * - home/homeReal은 경로 치환(`~/...`) 기준이다(design.md 6절).
 * - 파일 접근은 반드시 fs(safe-fs) 계층을 통한다(2차 방어).
 * - now는 테스트에서 시각을 고정하기 위한 주입 지점이다.
 */
import type { AnyNode, Edge, ScanError, Warning } from '@ai-env/schema';
import type { SafeFs } from './core/safe-fs';

/** 어댑터가 공유하는 실행 컨텍스트. */
export interface ScanContext {
  /** 스캔 기준 홈 디렉터리(절대경로). */
  home: string;
  /** 홈 디렉터리의 realpath. symlink로 우회한 경로도 치환하기 위해 필요하다. */
  homeReal: string;
  fs: SafeFs;
  now: () => Date;
}

/** 어댑터 하나의 스캔 출력. runner가 이를 모아 ScanResult를 만든다. */
export interface AdapterOutput {
  nodes: AnyNode[];
  edges: Edge[];
  warnings: Warning[];
  errors: ScanError[];
}
