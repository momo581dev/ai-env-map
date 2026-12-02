/**
 * 9b 단계 화면: 상단 요약 바(도구 수·노드 수·경고 수·오류 수) + React Flow 카드 보드.
 *
 * /api/scan을 호출한다. 갱신은 수동("다시 스캔")이며 새로고침이 곧 재스캔이다.
 * 보드는 Board.tsx가 담당한다.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ScanResult } from '@ai-env/schema';
import { Board } from './Board';

type Status = 'loading' | 'ready' | 'error';

export function App() {
  const [status, setStatus] = useState<Status>('loading');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(async () => {
    setStatus('loading');
    setErrorMsg('');
    setResult(null);
    try {
      const res = await fetch('/api/scan');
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

  const tools = result?.stats.tools;
  const warningCount = result?.warnings.length ?? 0;
  const errorCount = result?.errors.length ?? 0;
  return (
    <main className="app">
      <header className="app-header">
        <h1>ai-env-map</h1>
        <button type="button" onClick={() => void load()} disabled={status === 'loading'}>
          다시 스캔
        </button>
      </header>
      {status === 'loading' && <p className="state">스캔 중…</p>}
      {status === 'error' && <p className="state error">{errorMsg}</p>}
      {status === 'ready' && result !== null && tools !== undefined && (
        <>
          <dl className="stats">
            <div>
              <dt>도구 수</dt>
              <dd>{tools.installed + tools.notInstalled + tools.error}</dd>
            </div>
            <div>
              <dt>노드 수</dt>
              <dd>{result.stats.nodes}</dd>
            </div>
            <div>
              <dt>경고 수</dt>
              <dd className={warningCount > 0 ? 'stat-warn' : undefined}>{warningCount}</dd>
            </div>
            <div>
              <dt>오류 수</dt>
              <dd className={errorCount > 0 ? 'stat-error' : undefined}>{errorCount}</dd>
            </div>
          </dl>
          <Board result={result} />
        </>
      )}
    </main>
  );
}
