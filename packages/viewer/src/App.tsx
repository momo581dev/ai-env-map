/**
 * 10단계 화면: 프로젝트 선택 + 경고 바 + 검색·필터 + 요약 + 카드 보드 + 상세 패널.
 *
 * /api/scan을 호출한다. 갱신은 수동("다시 스캔")이며 새로고침이 곧 재스캔이다.
 * 프로젝트를 지정하면 /api/scan?project=<경로>로 전역과 프로젝트를 겹쳐 스캔한다.
 * 필터는 filterScanResult로 toFlow 입력 전에 적용된다(원본 result는 유지).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AnyNode, NodeKind, ScanResult } from '@ai-env/schema';
import { Board } from './Board';
import { FilterBar, type KindChoice } from './FilterBar';
import { ProjectBar } from './ProjectBar';
import { WarningsBar } from './Warnings';
import { DetailPanel } from './graph/DetailPanel';
import { Tier3BundleDetail } from './graph/Tier3BundleDetail';
import { filterScanResult, toolChoices, type NodeFilter } from './graph/filter';
import { findTier3Bundle } from './graph/tier3Bundle';
import { loadGroupTier3Links, saveGroupTier3Links } from './graph/bundleToggle';
import { readStaticScanResult } from './staticData';

type Status = 'loading' | 'ready' | 'error';

function formatScannedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ko-KR');
}

export function App() {
  const staticResult = useMemo(() => readStaticScanResult(), []);
  const isStatic = staticResult !== null;

  const [status, setStatus] = useState<Status>(isStatic ? 'ready' : 'loading');
  const [result, setResult] = useState<ScanResult | null>(staticResult);
  const [errorMsg, setErrorMsg] = useState('');
  const [filter, setFilter] = useState<NodeFilter>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 사용자가 입력한 프로젝트 경로 문자열(/… 또는 ~/…). 재스캔에도 그대로
  // 보내고(서버가 확장), result.scope.path의 `~/…` 표시 경로와는 별개다.
  const [appliedProject, setAppliedProject] = useState<string | undefined>(undefined);
  // "공유 링크 도구 묶기" 토글(기본 켬). localStorage에 기억한다.
  const [groupTier3Links, setGroupTier3Links] = useState<boolean>(loadGroupTier3Links);
  const abortRef = useRef<AbortController | null>(null);

  const changeGroupTier3Links = useCallback((value: boolean) => {
    setGroupTier3Links(value);
    saveGroupTier3Links(value);
  }, []);

  const load = useCallback(async (project?: string) => {
    // 새 요청이 오면 이전 요청을 abort해 늦게 온 옛 응답이 화면을 덮지 못하게 한다.
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setAppliedProject(project);
    setStatus('loading');
    setErrorMsg('');
    setResult(null);
    setSelectedId(null);
    try {
      const url = project === undefined ? '/api/scan' : `/api/scan?project=${encodeURIComponent(project)}`;
      const res = await fetch(url, { signal: controller.signal });
      const text = await res.text();
      if (!res.ok) {
        // 에러 바디가 JSON이면 그 메시지를, 아니면 상태 코드 문구를 쓴다.
        let message = `스캔 실패 (HTTP ${res.status})`;
        try {
          const parsed = JSON.parse(text) as { error?: unknown };
          if (typeof parsed.error === 'string' && parsed.error !== '') message = parsed.error;
        } catch {
          // JSON이 아니면 상태 코드 문구를 유지한다.
        }
        throw new Error(message);
      }
      if (controller.signal.aborted) return;
      setResult(JSON.parse(text) as ScanResult);
      setStatus('ready');
    } catch (e) {
      // abort로 끝난(대체된) 요청은 에러로 처리하지 않는다.
      if (controller.signal.aborted) return;
      setErrorMsg(e instanceof Error ? e.message : '스캔에 실패했습니다');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    if (isStatic) return;
    void load();
    return () => abortRef.current?.abort();
  }, [isStatic, load]);

  const currentProject = result?.scope.kind === 'project' ? result.scope.path : undefined;
  const filtered = useMemo(() => (result === null ? null : filterScanResult(result, filter)), [result, filter]);
  const kindChoices: KindChoice[] = useMemo(() => {
    if (result === null) return [];
    const count = new Map<NodeKind, number>();
    for (const n of result.nodes) count.set(n.kind, (count.get(n.kind) ?? 0) + 1);
    return [...count.entries()].map(([kind, c]) => ({ kind, count: c }));
  }, [result]);
  const tools = useMemo(() => (result === null ? [] : toolChoices(result)), [result]);
  const selectedNode: AnyNode | null = useMemo(
    () => result?.nodes.find((n) => n.id === selectedId) ?? null,
    [result, selectedId],
  );
  // 묶음 카드는 스캔 노드가 아니라 가상 그룹이므로 DetailPanel 대신
  // Tier3BundleDetail을 렌더링한다. 토글을 끄면 더 이상 묶음이 없다.
  const bundle = useMemo(
    () => (result === null || !groupTier3Links || selectedId === null ? null : findTier3Bundle(result, selectedId)),
    [result, groupTier3Links, selectedId],
  );

  const toolsStat = result?.stats.tools;
  return (
    <main className="app">
      <header className="app-header">
        <h1>ai-env-map</h1>
        {currentProject !== undefined && <span className="scope-label">프로젝트: {currentProject}</span>}
        {isStatic ? (
          <span className="snapshot-meta" title={staticResult.generatedAt}>
            정적 스냅샷 · {formatScannedAt(staticResult.generatedAt)}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => void load(appliedProject)}
            disabled={status === 'loading'}
          >
            다시 스캔
          </button>
        )}
      </header>
      {!isStatic && (
        <ProjectBar onApply={(p) => void load(p)} currentProject={currentProject} appliedProject={appliedProject} />
      )}
      {status === 'loading' && <p className="state">스캔 중…</p>}
      {status === 'error' && <p className="state error">{errorMsg}</p>}
      {status === 'ready' && result !== null && filtered !== null && toolsStat !== undefined && (
        <>
          <WarningsBar warnings={result.warnings} errors={result.errors} onSelectNode={setSelectedId} />
          <FilterBar filter={filter} onChange={setFilter} kindChoices={kindChoices} toolChoices={tools} groupTier3Links={groupTier3Links} onGroupTier3LinksChange={changeGroupTier3Links} />
          <dl className="stats">
            <div>
              <dt>도구 수</dt>
              <dd>{toolsStat.installed + toolsStat.notInstalled + toolsStat.error}</dd>
            </div>
            <div>
              <dt>노드 수</dt>
              <dd>{result.stats.nodes}</dd>
            </div>
            <div>
              <dt>경고 수</dt>
              <dd className={result.warnings.length > 0 ? 'stat-warn' : undefined}>{result.warnings.length}</dd>
            </div>
            <div>
              <dt>오류 수</dt>
              <dd className={result.errors.length > 0 ? 'stat-error' : undefined}>{result.errors.length}</dd>
            </div>
          </dl>
          <div className="content">
            <Board result={filtered} selectedNodeId={selectedId} onSelect={setSelectedId} groupTier3Links={groupTier3Links} />
            {bundle !== null
              ? <Tier3BundleDetail bundle={bundle} onClose={() => setSelectedId(null)} />
              : <DetailPanel node={selectedNode} nodes={result.nodes} edges={result.edges} warnings={result.warnings} onClose={() => setSelectedId(null)} />}
          </div>
        </>
      )}
    </main>
  );
}
