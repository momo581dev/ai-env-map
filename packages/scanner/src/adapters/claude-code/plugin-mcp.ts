/**
 * 플러그인 MCP 수집(3b 단계) — 기본 .mcp.json + 매니페스트 `mcpServers` 소스 병합.
 *
 * - 소스 순서: 기본 .mcp.json → 매니페스트 소스(경로 문자열 파일·인라인 객체,
 *   배열은 평탄화). 인라인 객체는 name→config 맵 그 자체다.
 * - 선언 정규화는 core/mcp의 buildMcpDecl을 그대로 재사용한다(지문·정제
 *   경로를 공유, 새 정제 로직 없음). `_meta`는 무시한다.
 */
import { join } from 'node:path';
import type { Emitter } from '../../core/emitter';
import { buildMcpDecl } from '../../core/mcp';
import { jsoncLineOf } from '../../core/parsers';
import { toDisplay } from '../../core/paths';
import { isRecord, linkPair, type PluginCompArgs } from './plugin-components';
import { readJsoncFile } from './plugin-files';
import type { ManifestSource, ManifestFileRef } from './plugin-manifest';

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

interface McpContext {
  a: PluginCompArgs;
  fileAbs: string;
  fileDisplay: string;
  text: string;
}

/** name→config 맵의 각 항목을 buildMcpDecl로 정규화해 노드를 만든다. */
function emitServers(a: PluginCompArgs, servers: Record<string, unknown>, c: McpContext): void {
  for (const [name, declValue] of Object.entries(servers)) {
    const decl = asRecord(declValue);
    if (decl === undefined) continue;
    const node = buildMcpDecl(
      {
        owner: ADAPTER_ID,
        scope: a.scope,
        badge: a.badge,
        via: a.pluginKey,
        name,
        file: c.fileAbs,
        keyPath: `mcpServers.${name}`,
        line: jsoncLineOf(c.text, ['mcpServers', name]),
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
    linkPair(a, node.id, c.fileDisplay);
  }
}

/** `mcpServers` 래퍼 파일(기본 .mcp.json·경로 문자열 소스)에서 맵을 뽑아 출력한다. */
async function collectFromFile(a: PluginCompArgs, fileAbs: string): Promise<void> {
  const file = await readJsoncFile(a.ctx, a.emitter, a.pluginNodeId, fileAbs);
  if (file === undefined) return;
  const servers = asRecord(file.value)?.['mcpServers'];
  const serversRecord = asRecord(servers);
  if (serversRecord === undefined) return;
  emitServers(a, serversRecord, { a, fileAbs, fileDisplay: toDisplay(fileAbs, a.ctx), text: file.text });
}

/** 매니페스트 `mcpServers` 소스(경로·인라인·배열)를 펼친다. */
async function collectFromSources(a: PluginCompArgs, sources: ManifestSource[]): Promise<void> {
  for (const src of sources) {
    if (src.kind === 'file') {
      await collectFromFile(a, src.abs);
      continue;
    }
    const mf: ManifestFileRef | undefined = a.manifest.file;
    if (mf === undefined) continue;
    const servers = asRecord(src.value);
    if (servers === undefined) continue;
    emitServers(a, servers, { a, fileAbs: mf.abs, fileDisplay: mf.display, text: mf.text });
  }
}

/** 플러그인 MCP 수집: 기본 .mcp.json + 매니페스트 `mcpServers` 소스(병합). */
export async function collectMcp(a: PluginCompArgs): Promise<void> {
  await collectFromFile(a, join(a.installPathAbs, a.manifest.dirs.mcp));
  await collectFromSources(a, a.manifest.mcpSources);
}
