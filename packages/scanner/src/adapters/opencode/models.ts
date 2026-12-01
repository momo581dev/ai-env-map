/**
 * opencode 모델 프로바이더(5단계).
 *
 * `provider.<id>` = `{name?, npm?, options?, models?}` → ModelProviderNode.
 * `options`는 apiKey·baseURL 등 **값을 절대 저장하지 않고 키 이름만**(keyNames)
 * 남긴다. `models`도 키 이름(modelIds)만 저장한다.
 */
import type { ModelProviderNode, OriginBadge, ScopeKind } from '@ai-env/schema';
import type { ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { providerNodeId, toolNodeId } from '../../core/ids';
import { jsoncLineOf } from '../../core/parsers';
import { keyNames } from '../../core/redact';
import type { ConfigSource } from './config';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/**
 * `provider` 객체로부터 ModelProviderNode를 만든다. tool → provider `contains`.
 * 만든 노드 개수를 돌려준다.
 */
export function buildProviders(
  ctx: ScanContext,
  emitter: Emitter,
  providerValue: unknown,
  origin: ConfigSource,
  scope: ScopeKind,
  badge: OriginBadge,
): number {
  if (!isRecord(providerValue)) return 0;
  const fileDisplay = origin.display;
  let count = 0;
  for (const [id, defValue] of Object.entries(providerValue)) {
    if (!isRecord(defValue)) continue;
    const options = isRecord(defValue['options']) ? defValue['options'] : undefined;
    const models = isRecord(defValue['models']) ? defValue['models'] : undefined;
    const name = asString(defValue['name']) ?? id;
    const npm = asString(defValue['npm']);
    const line = jsoncLineOf(origin.text, ['provider', id]);
    const evidence = {
      file: fileDisplay,
      keyPath: `provider.${id}`,
      ...(line !== undefined ? { line } : {}),
    };

    const node: ModelProviderNode = {
      id: providerNodeId(ADAPTER_ID, id),
      kind: 'model-provider',
      name,
      owner: ADAPTER_ID,
      providerId: id,
      ...(npm !== undefined ? { npm } : {}),
      optionKeys: keyNames(options),
      modelIds: keyNames(models),
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope,
          badge,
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
      evidence: [{ file: fileDisplay, keyPath: `provider.${id}` }],
    });
    count += 1;
  }
  return count;
}
