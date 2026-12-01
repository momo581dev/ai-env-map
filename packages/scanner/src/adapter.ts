/**
 * 어댑터 계약(design.md 2절 "Adapter 계약").
 *
 * - detect(): 설치 여부와 설정 루트를 돌려준다.
 * - scan(scope): 정규화 결과(AdapterOutput)를 돌려준다.
 * - 미설치는 "미설치", 파싱 실패는 "오류(경로·이유)"로 표시하고 다른
 *   어댑터는 계속 진행한다(러너가 격리한다).
 */
import type { Tier, ToolId } from '@ai-env/schema';
import type { AdapterOutput, ScanContext } from './context';
import { emptyOutput } from './core/merge';

/** 스캔 범위. 프로젝트 스캔은 절대경로 projectPath를 받는다. */
export type ScanScope = { kind: 'global' } | { kind: 'project'; projectPath: string };

/** detect 결과. installed일 때 설정 루트(절대경로)를 돌려준다. */
export type DetectResult = { installed: true; roots: string[] } | { installed: false };

/** 도구별 어댑터가 구현하는 계약. */
export interface Adapter {
  id: ToolId;
  tier: Tier;
  displayName: string;
  /** 어댑터 출력 종류. `orchestrator`(Orca)는 ToolNode 대신
   * OrchestratorNode를 내놓고, 러너가 기본 ToolNode 생성을 건너뛴다.
   * 명시하지 않으면 `tool`이다. */
  kind?: 'tool' | 'orchestrator';
  /** 프로젝트 범위 재스캔을 지원하는지. */
  supportsProjectScope: boolean;
  detect(ctx: ScanContext): Promise<DetectResult>;
  scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput>;
}

/**
 * 미설치 스텁 어댑터. detect는 항상 {installed:false}, scan은 항상 빈
 * 출력을 돌려준다. 실제 구현 전 단계의 자리표시자로 쓴다.
 */
export function stubAdapter(id: ToolId, tier: Tier, displayName: string, supportsProjectScope = false): Adapter {
  return {
    id,
    tier,
    displayName,
    supportsProjectScope,
    async detect(): Promise<DetectResult> {
      return { installed: false };
    },
    async scan(): Promise<AdapterOutput> {
      return emptyOutput();
    },
  };
}
