/**
 * opencode skills·instructions(5단계).
 *
 * - skills: `~/.config/opencode/skills/` 1단계 스캔(scanSkillsDir 위임).
 *   `skill/` 단수형 등 다른 경로는 I1 미확인이므로 v1에서 다루지 않는다.
 * - instructions: 문자열 배열. 각 항목은 `~` 치환 후 절대경로로 해석하고
 *   상대경로는 설정 파일 디렉터리 기준으로 해석한다. glob 패턴(`*` 포함)은
 *   해석하지 않고 건너뜀(노드 미생성). 파일이 없으면 무시한다.
 *   존재하면 readInstruction(본문 미저장)으로 읽고 tool → instruction
 *   `references` confirmed(evidence line=jsoncLineOf)을 만든다.
 */
import { basename, dirname, isAbsolute, resolve } from 'node:path';
import type { InstructionNode, OriginBadge, ScopeKind } from '@ai-env/schema';
import type { AdapterOutput, ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { toolNodeId } from '../../core/ids';
import { readInstruction } from '../../core/instructions';
import { expandTilde, toDisplay } from '../../core/paths';
import { jsoncLineOf } from '../../core/parsers';
import { scanSkillsDir } from '../../core/skills';
import type { ConfigSource } from './config';

const ADAPTER_ID = 'opencode' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);

/** 다른 스캐너(skills)의 출력을 이 emitter로 흡수한다(중복 병합 포함). */
function mergeInto(emitter: Emitter, out: AdapterOutput): void {
  for (const node of out.nodes) emitter.addNode(node);
  for (const edge of out.edges) emitter.addEdge(edge);
  for (const warning of out.warnings) emitter.warn(warning);
  for (const error of out.errors) emitter.error(error);
}

/** skills 디렉터리 스캔. 없으면 0. 만든 skill 노드 개수를 돌려준다. */
export async function scanOpencodeSkills(
  ctx: ScanContext,
  emitter: Emitter,
  dirAbs: string,
  scope: ScopeKind,
  badge: OriginBadge,
): Promise<number> {
  if (!(await ctx.fs.lstat(dirAbs))) return 0;
  const out = await scanSkillsDir(ctx, dirAbs, { owner: ADAPTER_ID, ownerNodeId: TOOL_NODE_ID, scope, badge });
  mergeInto(emitter, out);
  return out.nodes.filter((n) => n.kind === 'skill').length;
}

/** 파일명 기준 지침 role. */
function roleForInstructionFile(fileName: string): InstructionNode['role'] {
  if (fileName === 'AGENTS.md') return 'agents-md';
  if (fileName === 'CLAUDE.md') return 'claude-md';
  if (fileName === 'GEMINI.md') return 'gemini-md';
  return 'other';
}

/**
 * `instructions` 문자열 배열을 읽는다. 만든 instruction 노드 개수를 돌려준다.
 */
export async function scanOpencodeInstructions(
  ctx: ScanContext,
  emitter: Emitter,
  instructionsValue: unknown,
  origin: ConfigSource,
  scope: ScopeKind,
  badge: OriginBadge,
): Promise<number> {
  if (!Array.isArray(instructionsValue)) return 0;
  const cfgDir = dirname(origin.file);
  let count = 0;
  for (let i = 0; i < instructionsValue.length; i += 1) {
    const item = instructionsValue[i];
    if (typeof item !== 'string' || item === '') continue;
    // glob 패턴(`*` 포함)은 해석하지 않는다.
    if (item.includes('*')) continue;
    const expanded = expandTilde(item, ctx.home);
    const abs = isAbsolute(expanded) ? expanded : resolve(cfgDir, expanded);
    const stat = await ctx.fs.lstat(abs);
    // 파일이 없거나 디렉터리면 무시한다(오류 아님).
    if (!stat || (!stat.isFile && !stat.isSymlink)) continue;
    const res = await readInstruction(ctx, abs, roleForInstructionFile(basename(abs)), {
      tool: ADAPTER_ID,
      scope,
      badge,
    });
    if (!res.ok) {
      if (res.error.code !== 'ENOENT') {
        emitter.error({
          adapter: ADAPTER_ID,
          path: toDisplay(abs, ctx),
          code: toScanErrorCode(res.error.code),
          reason: '지침 파일을 읽지 못했습니다',
        });
      }
      continue;
    }
    const line = jsoncLineOf(origin.text, ['instructions', i]);
    emitter.addNode(res.value);
    emitter.addEdge({
      kind: 'references',
      from: TOOL_NODE_ID,
      to: res.value.id,
      confidence: 'confirmed',
      evidence: [
        { file: origin.display, keyPath: `instructions[${i}]`, ...(line !== undefined ? { line } : {}) },
      ],
    });
    count += 1;
  }
  return count;
}
