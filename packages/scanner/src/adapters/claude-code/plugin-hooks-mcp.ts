/**
 * 플러그인 구성요소 수집 — hooks.json·.mcp.json 부분.
 *
 * - hook은 이벤트·matcher·핸들러 type만 저장한다. command 필드는 읽지도
 *   저장하지도 않는다(design.md 5절: hook 명령 원문 비저장).
 * - MCP 선언은 buildMcpDecl로 정규화하고 `_meta`는 무시한다.
 */
import { join } from 'node:path';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { hookNodeId } from '../../core/ids';
import { buildMcpDecl } from '../../core/mcp';
import { jsoncLineOf, parseJsonc } from '../../core/parsers';
import { toDisplay } from '../../core/paths';
import { isRecord, linkPair, type PluginCompArgs } from './plugin-components';

const ADAPTER_ID = 'claude-code';

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return isRecord(v) ? v : undefined;
}

function asStringArray(v: unknown): string[] | undefined {
  return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : undefined;
}

/** MCP command 원시값을 문자열 또는 문자열 배열로 뽑는다. */
function extractCommand(v: unknown): string | string[] | undefined {
  if (typeof v === 'string' && v !== '') return v;
  if (Array.isArray(v)) {
    const arr = v.filter((x): x is string => typeof x === 'string');
    return arr.length > 0 ? arr : undefined;
  }
  return undefined;
}

interface JsoncFile {
  text: string;
  value: unknown;
}

/** JSONC 파일 읽기. ENOENT는 undefined(정상), 실패는 ScanError + parse-error 경고. */
async function readJsoncFile(a: PluginCompArgs, fileAbs: string): Promise<JsoncFile | undefined> {
  const display = toDisplay(fileAbs, a.ctx);
  const res = await a.ctx.fs.readText(fileAbs);
  if (!res.ok) {
    if (res.error.code !== 'ENOENT') {
      a.emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(res.error.code), reason: `설정 파일을 읽지 못했습니다 (${res.error.reason})` });
    }
    return undefined;
  }
  const parsed = parseJsonc(res.value);
  if (!parsed.ok) {
    a.emitter.error({ adapter: ADAPTER_ID, path: display, code: 'PARSE', ...(parsed.error.line !== undefined ? { line: parsed.error.line } : {}), ...(parsed.error.column !== undefined ? { column: parsed.error.column } : {}), reason: '설정 파일을 해석하지 못했습니다' });
    a.emitter.warn({ kind: 'parse-error', severity: 'warning', message: `설정 파일을 해석하지 못했습니다: ${display}`, nodeIds: [a.pluginNodeId], evidence: [{ file: display }] });
    return undefined;
  }
  return { text: res.value, value: parsed.value };
}

/**
 * 플러그인 hooks.json → HookGroupNode(managedBy 'plugin').
 * `{hooks: {Event: [{matcher?, hooks: [{type}]}]}}` 구조만 읽고 command는 무시한다.
 */
export async function collectHooks(a: PluginCompArgs): Promise<void> {
  const fileAbs = join(a.installPathAbs, a.dirs.hooks);
  const file = await readJsoncFile(a, fileAbs);
  if (!file) return;
  const fileDisplay = toDisplay(fileAbs, a.ctx);
  const hooks = asRecord(file.value)?.['hooks'];
  const hooksRecord = asRecord(hooks);
  if (hooksRecord === undefined) return;
  for (const [event, groupsValue] of Object.entries(hooksRecord)) {
    if (!Array.isArray(groupsValue)) continue;
    for (let i = 0; i < groupsValue.length; i += 1) {
      const group = asRecord(groupsValue[i]);
      if (group === undefined) continue;
      const matcher = typeof group['matcher'] === 'string' ? group['matcher'] : undefined;
      // 명령 원문(command)은 여기서 읽지 않는다. type만 수집한다.
      const handlers = Array.isArray(group['hooks']) ? group['hooks'].filter(isRecord) : [];
      const handlerTypes = [...new Set(handlers.map((h) => (typeof h['type'] === 'string' ? h['type'] : undefined)).filter((t): t is string => t !== undefined))].sort();
      const line = jsoncLineOf(file.text, ['hooks', event, i]);
      const nodeId = hookNodeId(ADAPTER_ID, a.scope, a.pluginKey, event, i);
      a.emitter.addNode({
        id: nodeId,
        kind: 'hook-group',
        name: matcher !== undefined ? `${event} · ${matcher}` : event,
        owner: ADAPTER_ID,
        event,
        ...(matcher !== undefined ? { matcher } : {}),
        managedBy: 'plugin',
        handlerCount: handlers.length,
        handlerTypes,
        occurrences: [
          {
            tool: ADAPTER_ID,
            scope: a.scope,
            badge: a.badge,
            via: a.pluginKey,
            path: { path: fileDisplay, isSymlink: false },
            evidence: [{ file: fileDisplay, keyPath: `hooks.${event}[${i}]`, ...(line !== undefined ? { line } : {}) }],
          },
        ],
        warningIds: [],
      });
      linkPair(a, nodeId, fileDisplay);
    }
  }
}

/** 플러그인 .mcp.json → McpServerNode. `mcpServers`만 읽고 `_meta`는 무시한다. */
export async function collectMcp(a: PluginCompArgs): Promise<void> {
  const fileAbs = join(a.installPathAbs, a.dirs.mcp);
  const file = await readJsoncFile(a, fileAbs);
  if (!file) return;
  const fileDisplay = toDisplay(fileAbs, a.ctx);
  const servers = asRecord(file.value)?.['mcpServers'];
  const serversRecord = asRecord(servers);
  if (serversRecord === undefined) return;
  for (const [name, declValue] of Object.entries(serversRecord)) {
    const decl = asRecord(declValue);
    if (decl === undefined) continue;
    const node = buildMcpDecl(
      {
        owner: ADAPTER_ID,
        scope: a.scope,
        badge: a.badge,
        via: a.pluginKey,
        name,
        file: fileAbs,
        keyPath: `mcpServers.${name}`,
        line: jsoncLineOf(file.text, ['mcpServers', name]),
        transportHint: typeof decl['type'] === 'string' ? decl['type'] : undefined,
        command: extractCommand(decl['command']),
        args: asStringArray(decl['args']),
        url: typeof decl['url'] === 'string' ? decl['url'] : undefined,
        env: asRecord(decl['env']),
        headers: asRecord(decl['headers']),
      },
      a.ctx,
    );
    a.emitter.addNode(node);
    linkPair(a, node.id, fileDisplay);
  }
}
