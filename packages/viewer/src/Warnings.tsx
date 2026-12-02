/**
 * 경고 바(10단계, design.md 7절).
 *
 * - 상단에 경고 종류별 개수 배지를 표시하고, 클릭하면 목록(메시지·근거 파일)이
 *   펼쳐진다. 항목 클릭은 해당 노드를 선택한다(상세 패널 + 보드 하이라이트).
 * - 오류(errors)는 별도 개수와 목록(경로·코드·이유)으로 표시한다.
 */
import { useMemo, useState } from 'react';
import { WARNING_KINDS, type ScanError, type Warning, type WarningKind } from '@ai-env/schema';
import { WARNING_KIND_LABELS } from './graph/labels';

type OpenSection = WarningKind | 'errors' | null;

function WarningItem({ w, onSelectNode }: { w: Warning; onSelectNode: (id: string) => void }) {
  const firstNode = w.nodeIds[0];
  return (
    <li>
      <button
        type="button"
        className="warn-item"
        onClick={() => {
          if (firstNode !== undefined) onSelectNode(firstNode);
        }}
        disabled={firstNode === undefined}
      >
        <span className="warn-msg">{w.message}</span>
        {w.evidence.length > 0 && (
          <span className="muted evidence-ref">
            {w.evidence.map((e) => (e.line !== undefined ? `${e.file}:${e.line}` : e.file)).join(', ')}
          </span>
        )}
      </button>
    </li>
  );
}

function ErrorItem({ err }: { err: ScanError }) {
  return (
    <li className="error-item">
      <code className="mono">{err.path ?? '(경로 없음)'}</code>
      <span className="badge badge-error">{err.code}</span>
      {err.line !== undefined && <span className="muted">:{err.line}</span>}
      <span>{err.reason}</span>
      <span className="muted">{err.adapter}</span>
    </li>
  );
}

export function WarningsBar({ warnings, errors, onSelectNode }: { warnings: Warning[]; errors: ScanError[]; onSelectNode: (id: string) => void }) {
  const [openSection, setOpenSection] = useState<OpenSection>(null);
  const byKind = useMemo(() => {
    const m = new Map<WarningKind, Warning[]>();
    for (const w of warnings) {
      const list = m.get(w.kind) ?? [];
      list.push(w);
      m.set(w.kind, list);
    }
    return m;
  }, [warnings]);

  if (warnings.length === 0 && errors.length === 0) return null;

  return (
    <section className="warnings-bar">
      <div className="warnings-summary">
        {WARNING_KINDS.map((kind) => {
          const count = byKind.get(kind)?.length ?? 0;
          if (count === 0) return null;
          return (
            <button
              key={kind}
              type="button"
              className={`warn-badge${openSection === kind ? ' is-open' : ''}`}
              onClick={() => setOpenSection(openSection === kind ? null : kind)}
            >
              {WARNING_KIND_LABELS[kind]} {count}
            </button>
          );
        })}
        <button
          type="button"
          className={`warn-badge warn-badge-error${openSection === 'errors' ? ' is-open' : ''}`}
          onClick={() => setOpenSection(openSection === 'errors' ? null : 'errors')}
          disabled={errors.length === 0}
        >
          오류 {errors.length}
        </button>
      </div>
      {openSection !== null && openSection !== 'errors' && byKind.get(openSection) !== undefined && (
        <ul className="warn-list">
          {byKind.get(openSection)!.map((w) => (
            <WarningItem key={w.id} w={w} onSelectNode={onSelectNode} />
          ))}
        </ul>
      )}
      {openSection === 'errors' && errors.length > 0 && (
        <ul className="warn-list">
          {errors.map((e, i) => (
            <ErrorItem key={i} err={e} />
          ))}
        </ul>
      )}
    </section>
  );
}
