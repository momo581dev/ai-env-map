/**
 * UI 문구 상수(10단계). 한국어 문구를 쓰고 도구명·키는 원문 그대로 둔다(design.md 7절).
 * GroupCard·FilterBar·Warnings·DetailPanel이 공유한다.
 */
import type { NodeKind, ToolId, WarningKind } from '@ai-env/schema';

export const KIND_LABELS: Record<NodeKind, string> = {
  tool: '도구',
  orchestrator: '오케스트레이터',
  'shared-store': '공유 저장소',
  subagent: '서브에이전트',
  skill: 'Skill',
  'mcp-server': 'MCP',
  plugin: 'Plugin',
  'hook-group': 'Hook',
  instruction: '지침',
  'model-provider': '모델',
};

export const TOOL_LABELS: Record<string, string> = {
  'claude-code': 'Claude Code',
  opencode: 'opencode',
  codex: 'Codex CLI',
  orca: 'Orca',
  cursor: 'Cursor',
  gemini: 'Gemini',
  antigravity: 'Antigravity',
  vscode: 'VS Code',
  'claude-desktop': 'Claude Desktop',
  shared: '공유 저장소',
};

export const ORIGIN_LABELS: Record<string, string> = {
  global: '전역',
  project: '프로젝트',
  'project-local': '프로젝트 전용',
  plugin: '플러그인',
  shared: '공유',
};

export const WARNING_KIND_LABELS: Record<WarningKind, string> = {
  'broken-symlink': '끊어진 symlink',
  'mcp-name-conflict': 'MCP 이름 충돌',
  'instruction-copy-mismatch': '지침 복사본 불일치',
  'skill-duplicate': 'skill 이름 중복',
  'parse-error': '어댑터 파싱 실패',
};

export const TOOL_STATUS_LABELS: Record<string, string> = {
  'not-installed': '미설치',
  error: '오류',
};

export function toolLabel(tool: ToolId): string {
  return TOOL_LABELS[tool] ?? tool;
}
