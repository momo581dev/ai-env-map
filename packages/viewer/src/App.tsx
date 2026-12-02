/**
 * 9a 단계 최소 화면.
 *
 * /api/scan을 호출해 도구 수·노드 수·오류 수만 텍스트로 표시한다.
 * 그래프 보드는 9b 단계에서 만든다.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ScanResult } from '@ai-env/schema';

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
  return (
    <main className="app">
      <h1>ai-env-map</h1>
      <button type="button" onClick={() => void load()} disabled={status === 'loading'}>
        다시 스캔
      </button>
      {status === 'loading' && <p className="state">스캔 중…</p>}
      {status === 'error' && <p className="state error">{errorMsg}</p>}
      {status === 'ready' && result !== null && tools !== undefined && (
        <dl className="stats">
          <div>
            <dt>도구 수</dt>
            <dd>
              {tools.installed + tools.notInstalled + tools.error} (설치 {tools.installed} · 미설치{' '}
              {tools.notInstalled} · 오류 {tools.error})
            </dd>
          </div>
          <div>
            <dt>노드 수</dt>
            <dd>{result.stats.nodes}</dd>
          </div>
          <div>
            <dt>오류 수</dt>
            <dd>{result.errors.length}</dd>
          </div>
        </dl>
      )}
    </main>
  );
}
