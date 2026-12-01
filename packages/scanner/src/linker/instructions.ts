/**
 * 링커 교차 판정 ③: 지침 복사본 비교(design.md 5절 "지침 복사본").
 *
 * - 원본은 `~/.ai/AGENTS.md`(role agents-md), 복사 후보는 `~/.codex/AGENTS.md`와
 *   `~/.gemini/GEMINI.md`로 고정돼 있다.
 * - normalizedSha256이 같으면 match. 다르면 본문이 저장돼 있지 않으므로 두 파일을
 *   SafeFs로 다시 읽어 contains만 판정하고 본문은 즉시 버린다(읽기 실패 시 판정 생략).
 * - 복사본 → 원본 copiedFrom 엣지를 만들고, mismatch면 경고를 남긴다.
 *
 * SafeFs는 전부 비동기라 이 판정만 비동기(async)다. 거부 목록·크기 상한·symlink
 * 실체 검사·accessLog 기록은 SafeFs(readText)가 그대로 담당한다.
 */
import type { AnyNode, Edge, Evidence, InstructionNode } from '@ai-env/schema';
import { edgeId } from '@ai-env/schema';
import { expandTilde } from '../core/paths';
import { containsNormalized } from '../core/instructions';
import type { ScanContext } from '../context';
import { mergeEvidence, pushWarning, type LinkerState } from './state';

const ORIGINAL_PATH = '~/.ai/AGENTS.md';
const COPY_PATHS = ['~/.codex/AGENTS.md', '~/.gemini/GEMINI.md'] as const;

type CopyStatus = 'match' | 'contains' | 'mismatch';

/** SafeFs로 절대경로의 본문을 읽는다. 실패면 undefined(판정 생략 근거). */
async function readVia(ctx: ScanContext, absPath: string): Promise<string | undefined> {
  const res = await ctx.fs.readText(absPath);
  return res.ok ? res.value : undefined;
}

/** match는 해시로, 나머지는 본문 재읽기로 판정한다. 읽기 실패면 undefined(생략). */
async function judgeCopy(ctx: ScanContext, original: InstructionNode, copy: InstructionNode): Promise<CopyStatus | undefined> {
  if (copy.normalizedSha256 === original.normalizedSha256) return 'match';
  const originalText = await readVia(ctx, expandTilde(original.realPath, ctx.home));
  const copyText = await readVia(ctx, expandTilde(copy.realPath, ctx.home));
  if (originalText === undefined || copyText === undefined) return undefined;
  return containsNormalized(copyText, originalText) ? 'contains' : 'mismatch';
}

/** 복사본 → 원본 copiedFrom 엣지를 만든다(같은 id면 evidence 합침). */
function addCopiedFromEdge(state: LinkerState, copyId: string, originalId: string, status: CopyStatus, evidence: Evidence[]): void {
  const id = edgeId('copiedFrom', copyId, originalId);
  const existing = state.edges.get(id);
  if (existing) {
    existing.evidence = mergeEvidence(existing.evidence, evidence);
    return;
  }
  const edge: Edge = { id, kind: 'copiedFrom', from: copyId, to: originalId, confidence: 'inferred', evidence, detail: { copyStatus: status } };
  state.edges.set(id, edge);
}

/** realPath 기준 instruction 노드를 찾는다. */
function findInstruction(state: LinkerState, realPath: string): InstructionNode | undefined {
  for (const node of state.nodes.values()) {
    if (node.kind === 'instruction' && node.realPath === realPath) return node;
  }
  return undefined;
}

/** 지침 복사본 판정을 수행한다. 원본이 없으면 아무것도 하지 않는다. */
export async function resolveInstructionCopies(state: LinkerState, ctx: ScanContext): Promise<void> {
  const original = findInstruction(state, ORIGINAL_PATH);
  if (!original || original.role !== 'agents-md') return;
  for (const copyPath of COPY_PATHS) {
    const copy = findInstruction(state, copyPath);
    if (!copy) continue;
    const status = await judgeCopy(ctx, original, copy);
    if (status === undefined) continue;
    const evidence: Evidence[] = [{ file: copy.realPath }, { file: original.realPath }];
    addCopiedFromEdge(state, copy.id, original.id, status, evidence);
    if (status === 'mismatch') {
      pushWarning(state, {
        kind: 'instruction-copy-mismatch',
        severity: 'warning',
        message: `${copy.realPath}가 공유 지침과 내용이 다릅니다`,
        nodeIds: [copy.id, original.id],
        evidence,
      });
    }
  }
}
