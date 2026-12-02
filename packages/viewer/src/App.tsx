/**
 * 10단계 화면: 프로젝트 선택 + 경고 바 + 검색·필터 + 요약 + 카드 보드 + 상세 패널.
 *
 * /api/scan을 호출한다. 갱신은 수동("다시 스캔")이며 새로고침이 곧 재스캔이다.
 * 프로젝트를 지정하면 /api/scan?project=<경로>로 전역과 프로젝트를 겹쳐 스캔한다.
 * 필터는 filterScanResult로 toFlow 입력 전에 적용된다(원본 result는 유지).
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { AnyNode, NodeKind, ScanResult } from '@ai-env/schema';
import { Board } from './Board';
import { FilterBar, type KindChoice } from './FilterBar';
import { ProjectBar } from './ProjectBar';
import { WarningsBar } from './Warnings';
import { DetailPanel } from './graph/DetailPanel';
import { filterScanResult, toolChoices, type NodeFilter } from './graph/filter';

type Status = 'loading' | 'ready' | 'error';

export function App() {
  const [status, setStatus] = useState<Status>('loading');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [filter, setFilter] = useState<NodeFilter>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const load = useCallback(async (project?: string) => {
    setStatus('loading');
    setErrorMsg('');
    setResult(null);
    setSelectedId(null);
    try {
      const url = project === undefined ? '/api/scan' : `/api/scan?project=${encodeURIComponent(project)}`;
      const res = await fetch(url);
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
      setResult(JSON.parse(text) as ScanResult);
      setStatus('ready');
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : '스캔에 실패했습니다');
      setStatus('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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

  const toolsStat = result?.stats.tools;
  return (
    <main className="app">
      <header className="app-header">
        <h1>ai-env-map</h1>
        {currentProject !== undefined && <span className="scope-label">프로젝트: {currentProject}</span>}
        <button
          type="button"
          onClick={() => void load(currentProject)}
          disabled={status === 'loading'}
        >
          다시 스캔
        </button>
      </header>
      <ProjectBar onApply={(p) => void load(p)} currentProject={currentProject} />
      {status === 'loading' && <p className="state">스캔 중…</p>}
      {status === 'error' && <p className="state error">{errorMsg}</p>}
      {status === 'ready' && result !== null && filtered !== null && toolsStat !== undefined && (
        <>
          <WarningsBar warnings={result.warnings} errors={result.errors} onSelectNode={setSelectedId} />
          <FilterBar filter={filter} onChange={setFilter} kindChoices={kindChoices} toolChoices={tools} />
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
            <Board result={filtered} selectedNodeId={selectedId} onSelect={setSelectedId} />
            <DetailPanel node={selectedNode} warnings={result.warnings} onClose={() => setSelectedId(null)} />
          </div>
        </>
      )}
    </main>
  );
}
