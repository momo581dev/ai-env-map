/**
 * MCP 선언 정규화(design.md 5절 "MCP 동일성").
 *
 * - 동일성은 이름이 아니라 실행 지문(fingerprint)으로 판정한다.
 * - 지문은 **정제 전** 값으로 계산하고, sha256 앞 16자만 저장한다.
 * - env·headers 값은 어디에도 저장하지 않는다(키 이름만).
 */
import { createHash } from 'node:crypto';
import type { Evidence, McpServerNode, McpTransport, OriginBadge, ScopeKind, ToolId } from '@ai-env/schema';
import type { ScanContext } from '../context';
import { mcpDeclId } from './ids';
import { tildify, toDisplay } from './paths';
import { keyNames, sanitizeArgs, sanitizeCommand, sanitizeUrl } from './redact';

/** 어댑터가 설정 파일에서 뽑아낸 MCP 선언 한 개(원본 값 그대로). */
export interface RawMcpDecl {
  owner: ToolId;
  scope: ScopeKind;
  badge: OriginBadge;
  via?: string;
  name: string;
  /** 선언이 있는 설정 파일(절대경로). */
  file: string;
  /** 설정 파일 안의 키 경로(예: `mcpServers.context7.command`). */
  keyPath: string;
  line?: number;
  /** 원격 서버의 전송 방식 힌트(예: `sse`). */
  transportHint?: string;
  /** 로컬 서버. 문자열이거나 [command, ...args] 배열일 수 있다. */
  command?: string | string[];
  args?: string[];
  url?: string;
  env?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  enabled?: boolean;
}

/** sha256 hex 앞 16자. */
function sha16(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/** 원격 URL의 지문 대상: 소문자 host + pathname(쿼리·userinfo 제외). */
function remoteTarget(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.host.toLowerCase()}${parsed.pathname}`;
  } catch {
    // 파싱 실패 URL도 결정적 지문을 만들어야 하므로 원문을 쓴다.
    return url;
  }
}

/**
 * 실행 지문(정제 전 값 기준, design.md 5절).
 *
 * - remote: `url\n` + 소문자 host + pathname(쿼리·userinfo 제외)
 * - stdio: `stdio\n` + tildify(command) + `\n` + args 조인(`\u0000`)
 * - 둘 다 없음: `unknown\n<owner>\n<scope>\n<via>\n<name>`의 해시.
 *   transport를 판단할 수 없는 선언은 서로 같은 지문으로 묶이면 안 되므로
 *   선언 식별자를 섞어 선언마다 고유하게 만든다(리뷰 H4).
 */
export function mcpFingerprint(
  i: { command?: string; args?: string[]; url?: string },
  ctx: Pick<ScanContext, 'home' | 'homeReal'>,
  id: { owner: ToolId; scope: ScopeKind; via?: string; name: string },
): string {
  if (i.url !== undefined && i.url !== '') {
    return sha16(`url\n${remoteTarget(i.url)}`);
  }
  if (i.command !== undefined && i.command !== '') {
    const args = (i.args ?? []).join('\u0000');
    const command = tildify(i.command, ctx.home, ctx.homeReal);
    return sha16(`stdio\n${command}\n${args}`);
  }
  return sha16(`unknown\n${id.owner}\n${id.scope}\n${id.via ?? '-'}\n${id.name}`);
}

/**
 * 원시 선언을 McpServerNode로 정규화한다.
 *
 * - command가 배열이면 `[0]`이 command, 나머지는 args 앞에 붙인다.
 * - transport: url 있으면 `http`(transportHint가 `sse`면 `sse`), command 있으면 `stdio`, 없으면 `unknown`.
 * - 표시용 command·args·url은 `~` 치환과 정제(비밀값 가리개)를 거친다.
 */
export function buildMcpDecl(raw: RawMcpDecl, ctx: ScanContext): McpServerNode {
  let command: string | undefined;
  let args: string[];
  if (Array.isArray(raw.command)) {
    const [head, ...rest] = raw.command;
    command = head;
    args = [...rest, ...(raw.args ?? [])];
  } else if (typeof raw.command === 'string' && raw.command !== '') {
    command = raw.command;
    args = raw.args ? [...raw.args] : [];
  } else {
    command = undefined;
    args = [];
  }

  let transport: McpTransport;
  if (raw.url !== undefined && raw.url !== '') {
    transport = raw.transportHint === 'sse' ? 'sse' : 'http';
  } else if (command !== undefined) {
    transport = 'stdio';
  } else {
    transport = 'unknown';
  }

  const fileDisplay = toDisplay(raw.file, ctx);
  const evidence: Evidence = {
    file: fileDisplay,
    ...(raw.line !== undefined ? { line: raw.line } : {}),
    keyPath: raw.keyPath,
  };

  const node: McpServerNode = {
    id: mcpDeclId(raw.owner, raw.scope, raw.via, raw.name),
    kind: 'mcp-server',
    name: raw.name,
    transport,
    fingerprint: mcpFingerprint({ command, args, url: raw.url }, ctx, {
      owner: raw.owner,
      scope: raw.scope,
      via: raw.via,
      name: raw.name,
    }),
    ...(command !== undefined ? { command: tildify(sanitizeCommand(command), ctx.home, ctx.homeReal) } : {}),
    ...(args.length > 0 ? { args: sanitizeArgs(args).map((a) => tildify(a, ctx.home, ctx.homeReal)) } : {}),
    ...(raw.url !== undefined && raw.url !== '' ? { url: sanitizeUrl(raw.url) } : {}),
    envKeys: keyNames(raw.env),
    headerKeys: keyNames(raw.headers),
    ...(raw.enabled !== undefined ? { enabled: raw.enabled } : {}),
    aliases: [],
    occurrences: [
      {
        tool: raw.owner,
        scope: raw.scope,
        badge: raw.badge,
        ...(raw.via !== undefined ? { via: raw.via } : {}),
        path: { path: fileDisplay, isSymlink: false },
        evidence: [evidence],
      },
    ],
    warningIds: [],
  };
  return node;
}
