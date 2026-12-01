/**
 * 러너: 어댑터들을 격리해 병렬 실행하고, 출력을 링커로 합쳐 ScanResult를 만든다.
 *
 * - 어댑터 하나의 실패(예외·타임아웃)는 다른 어댑터에 영향을 주지 않는다.
 *   예외 메시지·스택은 어디에도 넣지 않고 코드와 짧은 한국어 reason만 남긴다.
 * - homeReal은 홈의 realpath다. SafeFs에 realpath가 없어 resolveLink로
 *   확인하며, symlink가 아니거나 실패하면 home을 그대로 쓴다.
 * - 프로젝트 범위는 지원 어댑터에 한해 global 스캔 뒤 한 번 더 돌린다.
 * - 마지막에 결과 전체에서 홈 절대경로를 `~`로 치환한다(최종 안전장치).
 */
import { resolve as resolvePath } from 'node:path';
import { SCHEMA_VERSION } from '@ai-env/schema';
import type { AnyNode, DisplayPath, ScanError, ScanResult, ToolId, ToolNode } from '@ai-env/schema';
import { toolNodeId } from './core/ids';
import { toDisplay } from './core/paths';
import { createSafeFs } from './core/safe-fs';
import type { SafeFs } from './core/safe-fs';
import { emptyOutput, mergeOutputs } from './core/merge';
import { sanitizeResultPaths } from './core/final-guard';
import { link, type ScopedOutput } from './linker';
import { defaultAdapters, dynamicAdapters, sharedScanners } from './registry';
import type { Adapter, DetectResult, ScanScope } from './adapter';
import type { DynamicAdapter } from './adapters/tier3';
import type { AdapterOutput, ScanContext } from './context';
import { SCANNER_VERSION } from './version';

/** 러너 옵션. */
export interface ScanOptions {
  /** 스캔 기준 홈 디렉터리(절대경로 권장). */
  home: string;
  /** 프로젝트 경로. 지정하면 지원 어댑터에 프로젝트 범위를 한 번 더 돌린다. */
  project?: string;
  /** 기본값은 registry.defaultAdapters(). */
  adapters?: Adapter[];
  /** 테스트용 시각 주입. */
  now?: () => Date;
  /** 어댑터별 실행 상한. 기본 15000ms. */
  timeoutMs?: number;
  /** 기본값은 createSafeFs(). */
  fs?: SafeFs;
}

/** 타임아웃 신호용 내부 오류. 메시지는 만들지 않는다. */
class TimeoutSignal extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutSignal()), ms);
    p.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function isTimeout(e: unknown): boolean {
  return e instanceof TimeoutSignal;
}

/** 어댑터 실행 오류를 ScanError로 만든다. 원 메시지는 버린다. */
function adapterError(adapter: ToolId, timeout: boolean): ScanError {
  return timeout
    ? { adapter, reason: '어댑터 실행 시간이 초과되었습니다', code: 'TIMEOUT' }
    : { adapter, reason: '어댑터 실행 중 오류가 발생했습니다', code: 'UNKNOWN' };
}

/** 오류 목록을 (adapter,path,code,line,column,reason) 기준으로 중복 제거한다. */
function dedupeErrors(errors: ScanError[]): ScanError[] {
  const seen = new Set<string>();
  const out: ScanError[] = [];
  for (const e of errors) {
    const key = [e.adapter, e.path ?? '', e.code, e.line ?? '', e.column ?? '', e.reason].join('\u0000');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

/** 러너가 만드는 기본 ToolNode. */
function baseToolNode(a: Adapter, status: ToolNode['status'], roots: DisplayPath[], errors: ScanError[]): ToolNode {
  return {
    id: toolNodeId(a.id),
    kind: 'tool',
    name: a.displayName,
    toolId: a.id,
    tier: a.tier,
    status,
    partial: errors.length > 0,
    roots,
    counts: {},
    errors,
    occurrences: [],
    warningIds: [],
  };
}

/**
 * 어댑터 출력에서 이 어댑터의 ToolNode를 확정한다.
 * 출력에 ToolNode가 없으면 기본(installed) 노드를 만들고, 출력에 오류가
 * 있으면 partial을 true로 바꾸고 오류를 복사한다.
 */
function finalizeToolNode(a: Adapter, out: AdapterOutput, roots: DisplayPath[]): AdapterOutput {
  const ownId = toolNodeId(a.id);
  const isOwn = (n: AnyNode): n is ToolNode => n.kind === 'tool' && n.id === ownId;
  const own = out.nodes.find(isOwn);
  const others = out.nodes.filter((n) => !isOwn(n));
  let toolNode: ToolNode = own ?? baseToolNode(a, 'installed', roots, []);
  if (out.errors.length > 0) {
    toolNode = { ...toolNode, partial: true, errors: dedupeErrors([...toolNode.errors, ...out.errors]) };
  }
  return { nodes: [toolNode, ...others], edges: out.edges, warnings: out.warnings, errors: out.errors };
}

interface RunOpts {
  timeoutMs: number;
  projectPath?: string;
}

/**
 * 어댑터 하나를 실행한다. 모든 예외를 내부에서 처리하므로 절대 reject하지
 * 않는다(도달하지 못한 실패도 마지막 방어에서 ScanError로 바꾼다).
 *
 * 출력은 scope 태깅 목록으로 돌려준다. 전역은 1개, 프로젝트 스캔을 돌렸으면
 * 병합·확정된 출력(태그 global) 뒤에 프로젝트 출력을 별도로 붙인다. 프로젝트
 * 출력은 링커의 프로젝트 겹침(overlay) 판정을 위한 것이고, 오류는 병합 출력에
 * 이미 포함돼 있으므로 여기서는 비운다(중복 방지).
 */
async function runAdapter(a: Adapter, ctx: ScanContext, opts: RunOpts): Promise<ScopedOutput[]> {
  // 오케스트레이터 어댑터(Orca)는 ToolNode 대신 OrchestratorNode를 내놓는다.
  // 기본 ToolNode 생성(미설치·오류·finalize)을 전부 건너뛴다.
  const isOrchestrator = a.kind === 'orchestrator';
  const scoped = (output: AdapterOutput): ScopedOutput[] => [{ scope: 'global', output }];
  try {
    let detect: DetectResult;
    try {
      detect = await withTimeout(a.detect(ctx), opts.timeoutMs);
    } catch (e) {
      const err = adapterError(a.id, isTimeout(e));
      if (isOrchestrator) return scoped({ ...emptyOutput(), errors: [err] });
      return scoped({ ...emptyOutput(), nodes: [baseToolNode(a, 'error', [], [err])], errors: [err] });
    }
    if (!detect.installed) {
      // 미설치: 오케스트레이터는 아무것도(ToolNode 포함) 내보내지 않는다.
      if (isOrchestrator) return [];
      return scoped({ ...emptyOutput(), nodes: [baseToolNode(a, 'not-installed', [], [])] });
    }
    const roots = detect.roots.map((r) => toDisplay(r, ctx));
    try {
      const globalOut = await withTimeout(a.scan(ctx, { kind: 'global' }), opts.timeoutMs);
      let out = globalOut;
      let projectOut: AdapterOutput | undefined;
      if (opts.projectPath !== undefined && a.supportsProjectScope) {
        projectOut = await withTimeout(
          a.scan(ctx, { kind: 'project', projectPath: opts.projectPath }),
          opts.timeoutMs,
        );
        out = mergeOutputs(globalOut, projectOut);
      }
      // 오케스트레이터는 ToolNode 확정(finalizeToolNode)을 거치지 않는다.
      const main = isOrchestrator ? out : finalizeToolNode(a, out, roots);
      if (projectOut === undefined) return scoped(main);
      return [
        ...scoped(main),
        { scope: 'project', output: { ...projectOut, errors: [] } },
      ];
    } catch (e) {
      const err = adapterError(a.id, isTimeout(e));
      if (isOrchestrator) return scoped({ ...emptyOutput(), errors: [err] });
      return scoped({ ...emptyOutput(), nodes: [baseToolNode(a, 'error', roots, [err])], errors: [err] });
    }
  } catch {
    // 도달하지 않는다(방어). 어댑터 ID만 알면 되므로 코드는 UNKNOWN으로 고정한다.
    const err = adapterError(a.id, false);
    if (isOrchestrator) return scoped({ ...emptyOutput(), errors: [err] });
    return scoped({ ...emptyOutput(), nodes: [baseToolNode(a, 'error', [], [err])], errors: [err] });
  }
}

/**
 * 동적 어댑터(tier3 등)를 실행한다. detectAll 실패 시 어느 도구인지 알 수
 * 없어 pseudo ID(`tier3:unknown`)로 오류를 남긴다.
 */
async function runDynamic(d: DynamicAdapter, ctx: ScanContext, opts: RunOpts): Promise<ScopedOutput[]> {
  try {
    const found = await withTimeout(d.detectAll(ctx), opts.timeoutMs);
    const results = await Promise.all(found.map((a) => runAdapter(a, ctx, opts)));
    return results.flat();
  } catch (e) {
    const err = adapterError('tier3:unknown', isTimeout(e));
    return [{ scope: 'global', output: { ...emptyOutput(), errors: [err] } }];
  }
}

/**
 * 공유 저장소 스캐너를 실행한다. 공유 저장소는 전역 자산이므로 global
 * 범위로만 돌린다. 도구가 아니므로 ToolNode 없이 오류만 pseudo ID
 * (`shared`)로 귀속한다(7b단계: ToolId 'shared' 추가).
 */
async function runShared(
  scan: (ctx: ScanContext, scope: ScanScope) => Promise<AdapterOutput>,
  ctx: ScanContext,
  opts: RunOpts,
): Promise<ScopedOutput[]> {
  try {
    return [{ scope: 'global', output: await withTimeout(scan(ctx, { kind: 'global' }), opts.timeoutMs) }];
  } catch (e) {
    const err = adapterError('shared', isTimeout(e));
    return [{ scope: 'global', output: { ...emptyOutput(), errors: [err] } }];
  }
}

/** SafeFs에는 realpath가 없어 resolveLink로 홈의 실제 경로를 확인한다. */
async function resolveHomeReal(fs: SafeFs, home: string): Promise<string> {
  const info = await fs.resolveLink(home);
  if (info.isSymlink && info.realPath) return info.realPath;
  return home;
}

/** 스캔을 실행하고 ScanResult를 만든다. */
export async function runScan(o: ScanOptions): Promise<ScanResult> {
  const fs = o.fs ?? createSafeFs();
  const now = o.now ?? (() => new Date());
  const home = o.home;
  const homeReal = await resolveHomeReal(fs, home);
  const ctx: ScanContext = { home, homeReal, fs, now };
  const opts: RunOpts = { timeoutMs: o.timeoutMs ?? 15000 };
  if (o.project !== undefined) {
    // 존재 여부는 CLI에서 이미 검증하므로 여기서는 절대경로로만 해석한다.
    opts.projectPath = resolvePath(o.project);
  }

  const adapters = o.adapters ?? defaultAdapters();
  const tasks: Promise<ScopedOutput[]>[] = [
    ...adapters.map((a) => runAdapter(a, ctx, opts)),
    ...dynamicAdapters.map((d) => runDynamic(d, ctx, opts)),
    ...sharedScanners.map((s) => runShared(s, ctx, opts)),
  ];
  const settled = await Promise.allSettled(tasks);

  const outputs: ScopedOutput[] = [];
  for (const r of settled) {
    // 각 실행 함수가 예외를 내부에서 처리하므로 rejected에 도달하지 않는다.
    if (r.status === 'fulfilled') {
      outputs.push(...r.value);
    }
  }

  const linked = await link(outputs, ctx);
  const scope = opts.projectPath !== undefined
    ? { kind: 'project' as const, path: toDisplay(opts.projectPath, ctx) }
    : { kind: 'global' as const };

  const raw: ScanResult = {
    schemaVersion: SCHEMA_VERSION,
    generatedAt: now().toISOString(),
    scanner: { version: SCANNER_VERSION },
    platform: process.platform,
    scope,
    nodes: linked.nodes,
    edges: linked.edges,
    warnings: linked.warnings,
    errors: linked.errors,
    stats: { tools: { installed: 0, notInstalled: 0, error: 0 }, nodes: 0, edges: 0, warnings: 0 },
  };

  // 최종 안전장치: 어댑터가 홈 절대경로를 새도 결과에 남지 않게 한다.
  const safe = sanitizeResultPaths(raw, ctx);
  const tools = { installed: 0, notInstalled: 0, error: 0 };
  for (const n of safe.nodes) {
    if (n.kind !== 'tool') continue;
    if (n.status === 'installed') tools.installed += 1;
    else if (n.status === 'not-installed') tools.notInstalled += 1;
    else tools.error += 1;
  }
  safe.stats = {
    tools,
    nodes: safe.nodes.length,
    edges: safe.edges.length,
    warnings: safe.warnings.length,
  };
  return safe;
}
