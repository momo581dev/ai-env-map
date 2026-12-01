/**
 * 결정적 노드 ID 규칙(design.md 4절).
 *
 * 드래그 위치를 localStorage에 저장하므로 ID가 안정적이어야 한다.
 * 경로 인자는 이미 DisplayPath(`~/...`)라고 가정한다.
 */
import type { DisplayPath, ScopeKind, ToolId } from '@ai-env/schema';

/** 도구 카드 ID. */
export function toolNodeId(toolId: ToolId): string {
  return `tool:${toolId}`;
}

/** 오케스트레이터 카드 ID. v1은 Orca 하나다. */
export function orchNodeId(): string {
  return 'orch:orca';
}

/** 공유 저장소 카드 ID. */
export function storeNodeId(realPath: DisplayPath): string {
  return `store:${realPath}`;
}

/** skill 블록 ID. realpath(DisplayPath) 기준. */
export function skillNodeId(realPath: DisplayPath): string {
  return `skill:${realPath}`;
}

/** 지침 블록 ID. realpath(DisplayPath) 기준. */
export function instrNodeId(realPath: DisplayPath): string {
  return `instr:${realPath}`;
}

/** MCP 선언 단계 ID. via가 없으면 `-`가 들어간다. 링커 병합 후에는 mcpFpId를 쓴다. */
export function mcpDeclId(tool: ToolId, scope: ScopeKind, via: string | undefined, name: string): string {
  return `mcpdecl:${tool}:${scope}:${via ?? '-'}:${name}`;
}

/** MCP 병합 단계 ID(지문 기준). */
export function mcpFpId(fingerprint: string): string {
  return `mcp:fp:${fingerprint}`;
}

/** 서브에이전트 블록 ID. */
export function agentNodeId(tool: ToolId, scope: ScopeKind, via: string | undefined, name: string): string {
  return `agent:${tool}:${scope}:${via ?? '-'}:${name}`;
}

/**
 * 플러그인 블록 ID. installScope(user·project·local)가 id에 들어가므로
 * 같은 키의 user 항목과 local 항목이 별도 노드가 된다(리뷰 M6).
 * installScope를 모르면 `-`가 들어간다.
 */
export function pluginNodeId(tool: ToolId, installScope: string | undefined, pluginKey: string): string {
  return `plugin:${tool}:${installScope ?? '-'}:${pluginKey}`;
}

/** hook 그룹 블록 ID. index는 같은 이벤트 안에서 0부터 매긴다. */
export function hookNodeId(tool: ToolId, scope: ScopeKind, via: string | undefined, event: string, index: number): string {
  return `hook:${tool}:${scope}:${via ?? '-'}:${event}:${index}`;
}

/** 모델 프로바이더 블록 ID. */
export function providerNodeId(tool: ToolId, providerId: string): string {
  return `provider:${tool}:${providerId}`;
}
