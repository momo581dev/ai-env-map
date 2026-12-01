/**
 * Orca 오케스트레이터 어댑터(7단계).
 *
 * Orca는 설정 파일이 없어 흔적으로 추론한다(design.md 3절):
 * - ToolNode를 만들지 않고 OrchestratorNode `orch:orca`만 내놓는다
 *   (러너가 kind==='orchestrator'이면 기본 ToolNode 생성을 건너뛴다).
 * - hookScripts: `~/.orca/agent-hooks/` 1단계 파일 중 `<target>-hook.sh`
 *   패턴. 스크립트 내용은 읽지 않는다(lstat·readDir만).
 * - target이 도구 ID로 매핑되면 `tool:<id>` → `orch:orca` `hookedBy`
 *   possible 엣지(확정 관계는 각 도구 어댑터가 만든다. 중복 정리는 8단계
 *   링커가 한다).
 * - `~/.agents/.orca-skill-digests`는 존재만 확인(lstat)해 occurrence
 *   evidence note를 남긴다. 내용 읽지 않음(I12).
 * - 앱 데이터(`~/Library/Application Support/Orca`)·`~/orca/workspaces`
 *   는 읽지 않는다.
 */
import { join } from 'node:path';
import type { OrchestratorNode, PathRef, ToolId } from '@ai-env/schema';
import type { Adapter, DetectResult, ScanScope } from '../../adapter';
import type { AdapterOutput, ScanContext } from '../../context';
import { createEmitter } from '../../core/emitter';
import { orchNodeId, toolNodeId } from '../../core/ids';
import { toDisplay } from '../../core/paths';
import { emptyOutput } from '../../core/merge';

const ADAPTER_ID = 'orca' as const;
const ORCH_ID = orchNodeId();

/** hook 스크립트 파일명 `<target>-hook.sh` → target 이름. */
const HOOK_FILE = /^(.+)-hook\.sh$/;

/** 스크립트 target 이름 → schema ToolId 매핑 표. */
const TARGET_TO_TOOL: Record<string, ToolId> = {
  claude: 'claude-code',
  codex: 'codex',
  cursor: 'cursor',
  antigravity: 'antigravity',
  opencode: 'opencode',
};

/** `~/.orca/agent-hooks/`의 `<target>-hook.sh` 파일 목록(내용 미열람). */
async function scanHookScripts(ctx: ScanContext): Promise<{ target: string; path: PathRef }[]> {
  const dir = join(ctx.home, '.orca', 'agent-hooks');
  const res = await ctx.fs.readDir(dir);
  if (!res.ok) return [];
  const out: { target: string; path: PathRef }[] = [];
  for (const entry of res.value) {
    if (!entry.isFile && !entry.isSymlink) continue;
    const m = HOOK_FILE.exec(entry.name);
    if (!m) continue;
    out.push({
      target: m[1] ?? '',
      path: { path: toDisplay(join(dir, entry.name), ctx), isSymlink: entry.isSymlink },
    });
  }
  return out.sort((a, b) => (a.path.path < b.path.path ? -1 : a.path.path > b.path.path ? 1 : 0));
}

export const orcaAdapter: Adapter = {
  id: ADAPTER_ID,
  tier: 1,
  displayName: 'Orca',
  supportsProjectScope: false,
  /** ToolNode가 아니라 OrchestratorNode를 내놓는 어댑터다. */
  kind: 'orchestrator',

  /** `~/.orca/` 디렉터리(또는 symlink)가 있으면 설치됨. */
  async detect(ctx: ScanContext): Promise<DetectResult> {
    const root = join(ctx.home, '.orca');
    const stat = await ctx.fs.lstat(root);
    if (stat && (stat.isDirectory || stat.isSymlink)) return { installed: true, roots: [root] };
    return { installed: false };
  },

  async scan(ctx: ScanContext, scope: ScanScope): Promise<AdapterOutput> {
    if (scope.kind !== 'global') return emptyOutput();
    const emitter = createEmitter();
    const root = join(ctx.home, '.orca');

    const hookScripts = await scanHookScripts(ctx);
    for (const hook of hookScripts) {
      const toolId = TARGET_TO_TOOL[hook.target];
      if (!toolId) continue;
      emitter.addEdge({
        kind: 'hookedBy',
        from: toolNodeId(toolId),
        to: ORCH_ID,
        confidence: 'possible',
        evidence: [{ file: hook.path.path, note: '훅 스크립트만 확인됨' }],
      });
    }

    // I12: 공유 skill 다이제스트 존재 확인(내용 읽지 않음).
    const digestsAbs = join(ctx.home, '.agents', '.orca-skill-digests');
    const digestsStat = await ctx.fs.lstat(digestsAbs);

    const rootDisplay = toDisplay(root, ctx);
    const node: OrchestratorNode = {
      id: ORCH_ID,
      kind: 'orchestrator',
      name: 'Orca',
      orchestratorId: 'orca',
      hookScripts,
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope: 'global',
          badge: 'global',
          path: { path: rootDisplay, isSymlink: false },
          evidence: [
            { file: rootDisplay },
            ...(digestsStat
              ? [{ file: toDisplay(digestsAbs, ctx), note: '공유 skill 다이제스트 존재' }]
              : []),
          ],
        },
      ],
      warningIds: [],
    };
    emitter.addNode(node);
    return emitter.output();
  },
};
