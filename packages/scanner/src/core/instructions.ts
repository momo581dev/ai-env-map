/**
 * 지침(instruction) 비교·읽기 유틸(design.md 5절 "지침 복사본", 6절 "본문 비저장").
 *
 * - 복사본 비교는 정규화(줄바꿈 통일, 줄 끝 공백 제거, 연속 빈 줄 축약,
 *   전체 앞뒤 공백 제거) 후 해시로 한다.
 * - `readInstruction`은 본문 텍스트를 반환값 어디에도 남기지 않는다.
 */
import { createHash } from 'node:crypto';
import { basename, dirname, isAbsolute, join } from 'node:path';
import type { InstructionNode, OriginBadge, ScopeKind, ToolId } from '@ai-env/schema';
import type { ScanContext } from '../context';
import { instrNodeId } from './ids';
import { expandTilde, tildify, toDisplay } from './paths';
import type { Res } from './safe-fs';

/**
 * 비교 전 정규화: CRLF/CR→LF, 각 줄 끝 공백 제거, 연속 빈 줄 1개로 축약,
 * 전체 앞뒤 공백 제거.
 */
export function normalizeForCompare(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let prevBlank = false;
  for (const line of lines) {
    const trimmed = line.replace(/[ \t]+$/u, '');
    if (trimmed === '') {
      if (prevBlank) continue;
      prevBlank = true;
    } else {
      prevBlank = false;
    }
    out.push(trimmed);
  }
  return out.join('\n').trim();
}

/** 정규화 후 `copy`가 `original`을 포함하는지 판별한다(원본이 비어 있으면 false). */
export function containsNormalized(copy: string, original: string): boolean {
  const normalizedOriginal = normalizeForCompare(original);
  if (normalizedOriginal === '') return false;
  return normalizeForCompare(copy).includes(normalizedOriginal);
}

/** 토큰이 경로로 취급할 만한 형태인지(`.`·`~`로 시작, 또는 `/` 포함). */
function isPathToken(token: string): boolean {
  return token.startsWith('.') || token.startsWith('~') || token.includes('/');
}

/**
 * 지침 본문에서 `@import` 토큰을 추출한다.
 *
 * - 공백 또는 줄 시작 뒤의 `@` + 경로 토큰만 대상이다(`@~/...`, `@./...`,
 *   `@/abs`, `@상대/경로.md`).
 * - `@` 앞에 단어 문자가 있으면(이메일 `a@b.c` 등) 제외한다.
 * - 펜스 코드 블록(``` 또는 ~~~) 내부와 인라인 코드(백틱) 안은 제외한다.
 * - 반환 값은 `@`를 제외한 토큰이며, 같은 토큰은 한 번만(순서 유지).
 */
export function extractClaudeImports(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let fenceChar: string | null = null;

  for (const line of text.split('\n')) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? '';
      const ch = marker.charAt(0);
      if (fenceChar === null) {
        fenceChar = ch;
        continue;
      }
      if (fenceChar === ch) fenceChar = null;
      continue;
    }
    if (fenceChar !== null) continue;

    // 인라인 코드는 제외하되 토큰이 붙어 붙지 않게 공백으로 치환한다.
    const stripped = line.replace(/`[^`]*`/g, ' ');
    for (const match of stripped.matchAll(/(^|\s)@(\S+)/g)) {
      const token = match[2] ?? '';
      if (!isPathToken(token)) continue;
      if (seen.has(token)) continue;
      seen.add(token);
      out.push(token);
    }
  }
  return out;
}

/**
 * import 토큰을 절대경로로 해석한다.
 * `~`는 홈으로, 절대경로는 그대로, 나머지는 지침 파일 디렉터리 기준으로.
 */
function resolveImportTarget(token: string, baseFileAbs: string, home: string): string {
  if (token === '~' || token.startsWith('~/')) return expandTilde(token, home);
  if (isAbsolute(token)) return token;
  return join(dirname(baseFileAbs), token);
}

/** symlink 원본(raw)에서 홈 치환만 한 DisplayPath. 상대 원문은 그대로 둔다. */
function linkTargetDisplay(raw: string, ctx: Pick<ScanContext, 'home' | 'homeReal'>): string {
  return isAbsolute(raw) ? tildify(raw, ctx.home, ctx.homeReal) : raw;
}

/** readInstruction 옵션. */
export interface ReadInstructionOptions {
  tool: ToolId;
  scope: ScopeKind;
  badge: OriginBadge;
  via?: string;
}

/**
 * 지침 파일을 읽고 InstructionNode를 만든다.
 *
 * - `~`/상대경로 import는 파일 디렉터리 기준으로 해석하고, 대상이 없으면
 *   `missing: true`를 붙인다.
 * - 실패 시 `{ok:false, error}`를 돌려준다.
 * - **본문 텍스트는 반환값 어디에도 남기지 않는다**(해시와 import 목록만).
 */
export async function readInstruction(
  ctx: ScanContext,
  absPath: string,
  role: InstructionNode['role'],
  o: ReadInstructionOptions,
): Promise<Res<InstructionNode>> {
  const display = toDisplay(absPath, ctx);
  const link = await ctx.fs.resolveLink(absPath);
  const realAbs = link.realPath ?? absPath;
  const realDisplay = toDisplay(realAbs, ctx);

  const textRes = await ctx.fs.readText(absPath);
  if (!textRes.ok) return textRes;
  const text = textRes.value;

  const imports: InstructionNode['imports'] = [];
  for (const token of extractClaudeImports(text)) {
    const targetAbs = resolveImportTarget(token, absPath, ctx.home);
    const resolved = toDisplay(targetAbs, ctx);
    const stat = await ctx.fs.lstat(targetAbs);
    imports.push(stat ? { raw: token, resolved } : { raw: token, resolved, missing: true });
  }

  const pathRef: InstructionNode['occurrences'][number]['path'] = {
    path: display,
    realPath: realDisplay,
    isSymlink: link.isSymlink,
    ...(link.isSymlink && link.raw !== undefined ? { linkTarget: linkTargetDisplay(link.raw, ctx) } : {}),
  };

  const node: InstructionNode = {
    id: instrNodeId(realDisplay),
    kind: 'instruction',
    name: basename(realDisplay),
    role,
    realPath: realDisplay,
    bytes: Buffer.byteLength(text, 'utf8'),
    sha256: createHash('sha256').update(text, 'utf8').digest('hex'),
    normalizedSha256: createHash('sha256').update(normalizeForCompare(text), 'utf8').digest('hex'),
    imports,
    occurrences: [
      {
        tool: o.tool,
        scope: o.scope,
        badge: o.badge,
        ...(o.via !== undefined ? { via: o.via } : {}),
        path: pathRef,
        evidence: [{ file: display }],
      },
    ],
    warningIds: [],
  };
  return { ok: true, value: node };
}
