/**
 * @ai-env/scanner — 도구 설정 스캐너.
 *
 * 2a단계: 기반 유틸(경로·안전 파일 읽기·파서·값 정제).
 * 2b단계: 판정 유틸(ID·emitter·MCP·hook·지침·skill).
 * 2c단계: 어댑터 계약·러너·링커·어댑터 스텁·registry·CLI.
 * 실제 도구 파싱은 3단계 이후에서 추가된다.
 */
import type { ProjectCandidate } from '@ai-env/schema';

export * from './context';
export * from './core/paths';
export * from './core/safe-fs';
export * from './core/parsers';
export * from './core/redact';
export * from './core/ids';
export * from './core/emitter';
export * from './core/mcp';
export * from './core/hooks';
export * from './core/instructions';
export * from './core/skills';
export * from './core/errors';
export * from './core/merge';
export * from './core/final-guard';
export * from './adapter';
export * from './version';
export * from './registry';
export * from './linker';
export * from './runner';

/**
 * 프로젝트 선택 목록의 후보를 모은다.
 * 출처는 `~/.claude.json`의 projects 키 이름과 Codex trust_level 경로이며
 * 경로만 읽는다(design.md 7절). 실제 구현은 3·6단계에서 한다.
 */
export async function listProjectCandidates(_opts: { home: string }): Promise<ProjectCandidate[]> {
  // TODO(3·6단계)
  return [];
}
