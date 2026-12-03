/**
 * 도구가 기본 동작으로 직접 읽는 skill 디렉터(기본 탐색 경로) 목록.
 * 공식 문서 기준, 도구 버전 재확인 필요(design.md 8절).
 *
 * symlink가 없어도 `readsFrom` 엣지로 도구 → 저장소/도구 관계를 남기기 위한
 * 데이터다. 여기에 없는 경로는 읽지 않는다(6절 화이트리스트 원칙).
 */
import type { Confidence, ToolId } from '@ai-env/schema';

/** readsFrom 대상. 공유 저장소 카드 또는 다른 도구 카드다. */
export type NativeRootTarget = { kind: 'shared-store' } | { kind: 'tool'; toolId: ToolId };

/** 도구 1개의 기본 skill 탐색 경로. `rel`은 홈 기준 상대경로다. */
export interface NativeSkillRoot {
  tool: ToolId;
  rel: string;
  target: NativeRootTarget;
  confidence: Confidence;
  source: string;
}

export const NATIVE_SKILL_ROOTS: readonly NativeSkillRoot[] = [
  { tool: 'opencode', rel: '.agents/skills', target: { kind: 'shared-store' }, confidence: 'confirmed', source: 'opencode Agent Skills 문서' },
  { tool: 'opencode', rel: '.claude/skills', target: { kind: 'tool', toolId: 'claude-code' }, confidence: 'possible', source: 'opencode Agent Skills 문서. OPENCODE_DISABLE_CLAUDE_CODE_SKILLS로 끌 수 있음' },
  { tool: 'codex', rel: '.agents/skills', target: { kind: 'shared-store' }, confidence: 'confirmed', source: 'Codex Agent Skills 문서(USER scope)' },
];
