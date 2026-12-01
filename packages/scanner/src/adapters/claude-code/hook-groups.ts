/**
 * Claude Code hook 그룹 스캔(core.ts에서 분리, 150줄 규칙).
 *
 * - settings.json·settings.local.json의 `hooks.<Event>[]`를 이벤트×그룹
 *   인덱스마다 HookGroupNode로 정규화한다.
 * - via(리뷰 H3): settings.local.json은 'local'을 넣어 같은 scope·이벤트·
 *   인덱스의 settings.json hook과 id가 겹치지 않게 한다.
 * - managedBy: 그룹 안 command에 classifyHookManager를 적용해
 *   orca > kmux > usage-bar > user 우선순위. command 원문은 분류에만 쓴다.
 * - detectOrcaHookRef가 참이면 HookGroup → orch:orca `hookedBy` confirmed.
 */
import type { Evidence, HookGroupNode, HookManager, OriginBadge, ScopeKind } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { classifyHookManager, detectOrcaHookRef } from '../../core/hooks';
import { hookNodeId, orchNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';
import { jsoncLineOf } from '../../core/parsers';

const ADAPTER_ID = 'claude-code';
const TOOL_NODE_ID = `tool:${ADAPTER_ID}`;

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/** hook 개수를 더할 대상. 러너 CoreCounts가 구조로 만족한다. */
export interface HookCounts {
  hooks: number;
}

/** hook 그룹 스캔 옵션. via는 노드 ID에 들어가는 경유지다. */
export interface ScanHookGroupsOptions {
  scope: ScopeKind;
  badge: OriginBadge;
  via: string | undefined;
  counts: HookCounts;
}

/** 파싱된 settings의 `hooks.<Event>[]`를 HookGroupNode로 정규화한다. */
export async function scanHookGroups(
  ctx: ScanContext,
  emitter: Emitter,
  fileAbs: string,
  fileText: string,
  hooksValue: unknown,
  o: ScanHookGroupsOptions,
): Promise<void> {
  if (!isRecord(hooksValue)) return;
  const fileDisplay = toDisplay(fileAbs, ctx);
  for (const [event, groupsValue] of Object.entries(hooksValue)) {
    if (!Array.isArray(groupsValue)) continue;
    for (let i = 0; i < groupsValue.length; i += 1) {
      const groupValue = groupsValue[i];
      if (!isRecord(groupValue)) continue;
      const matcher = asString(groupValue['matcher']);
      const handlers = Array.isArray(groupValue['hooks'])
        ? groupValue['hooks'].filter(isRecord)
        : [];

      const handlerTypes = [
        ...new Set(
          handlers
            .map((h) => asString(h['type']))
            .filter((t): t is string => t !== undefined),
        ),
      ].sort();

      // 명령 원문은 관리 주체·Orca 판별에만 쓰고 저장·로그하지 않는다.
      let hasOrca = false;
      const managers = new Set<HookManager>();
      for (const handler of handlers) {
        const command = handler['command'];
        if (typeof command !== 'string' || command === '') continue;
        if (detectOrcaHookRef(command)) hasOrca = true;
        managers.add(classifyHookManager(command));
      }
      const managedBy: HookManager = hasOrca
        ? 'orca'
        : managers.has('kmux')
          ? 'kmux'
          : managers.has('usage-bar')
            ? 'usage-bar'
            : 'user';

      const keyPath = `hooks.${event}[${i}]`;
      const line = jsoncLineOf(fileText, ['hooks', event, i]);
      const evidence: Evidence = {
        file: fileDisplay,
        keyPath,
        ...(line !== undefined ? { line } : {}),
      };

      const node: HookGroupNode = {
        id: hookNodeId(ADAPTER_ID, o.scope, o.via, event, i),
        kind: 'hook-group',
        name: matcher !== undefined ? `${event} · ${matcher}` : event,
        owner: ADAPTER_ID,
        event,
        ...(matcher !== undefined ? { matcher } : {}),
        managedBy,
        handlerCount: handlers.length,
        handlerTypes,
        occurrences: [
          {
            tool: ADAPTER_ID,
            scope: o.scope,
            badge: o.badge,
            path: { path: fileDisplay, isSymlink: false },
            evidence: [evidence],
          },
        ],
        warningIds: [],
      };
      emitter.addNode(node);
      emitter.addEdge({
        kind: 'contains',
        from: TOOL_NODE_ID,
        to: node.id,
        confidence: 'confirmed',
        evidence: [{ file: fileDisplay }],
      });
      if (hasOrca) {
        // orch:orca 노드는 7단계(Orca 흔적 추론)에서 만들어지므로,
        // 그 전에 러너 링커가 이 엣지를 from/to 존재 검사에서 떨어뜨린다.
        emitter.addEdge({
          kind: 'hookedBy',
          from: node.id,
          to: orchNodeId(),
          confidence: 'confirmed',
          evidence: [evidence],
        });
      }
      o.counts.hooks += 1;
    }
  }
}
