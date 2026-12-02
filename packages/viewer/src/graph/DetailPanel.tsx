/**
 * 상세 패널(10단계, design.md 7절).
 *
 * - 선택된 노드의 저장된 필드만 표시한다: 이름, 종류, description,
 *   occurrences(도구·scope·badge·via + 경로·realPath·symlink 대상),
 *   근거 evidence(파일·줄), 연결된 경고.
 * - 비밀값은 스캔 단계에서 이미 버려졌으므로 표시용 추가 정제는 없다.
 * - 경로 옆 "파일 열기"(open -t)·"Finder에서 보기"(open -R) 버튼은
 *   POST /api/open으로 열린다(허용 경로 판정은 서버 몫).
 */
import { useState } from 'react';
import type { AnyNode, Occurrence, Warning } from '@ai-env/schema';
import { KIND_LABELS, ORIGIN_LABELS, WARNING_KIND_LABELS, toolLabel } from './labels';
import { openPath } from '../openClient';

/** 경로 한 줄 + 파일 열기 버튼. 실패 메시지는 인라인으로 보인다. */
function PathRow({ label, displayPath }: { label?: string; displayPath: string }) {
  const [error, setError] = useState<string | null>(null);
  const run = (reveal: boolean) => {
    void openPath(displayPath, reveal).then(setError);
  };
  return (
    <div className="detail-row">
      {label !== undefined && <span className="detail-key">{label}</span>}
      <code className="mono">{displayPath}</code>
      <span className="path-actions">
        <button type="button" onClick={() => run(false)}>파일 열기</button>
        <button type="button" onClick={() => run(true)}>Finder에서 보기</button>
      </span>
      {error !== null && <span className="detail-error">{error}</span>}
    </div>
  );
}

function OccurrenceRow({ o }: { o: Occurrence }) {
  return (
    <div className="occurrence">
      <div className="badge-row">
        <span className="badge">{toolLabel(o.tool)}</span>
        <span className="badge">{o.scope === 'global' ? '전역' : '프로젝트'}</span>
        <span className="badge">{ORIGIN_LABELS[o.badge] ?? o.badge}</span>
        {o.via !== undefined && <span className="badge">via {o.via}</span>}
      </div>
      <PathRow displayPath={o.path.path} />
      {o.path.realPath !== undefined && o.path.realPath !== o.path.path && (
        <PathRow label="realPath" displayPath={o.path.realPath} />
      )}
      {o.path.linkTarget !== undefined && <PathRow label="symlink 대상" displayPath={o.path.linkTarget} />}
      {o.evidence.map((ev, i) => (
        <div key={i} className="evidence-row">
          <code className="mono">{ev.file}</code>
          {ev.line !== undefined && <span className="muted">:{ev.line}</span>}
          {ev.keyPath !== undefined && <span className="muted">{ev.keyPath}</span>}
          {ev.note !== undefined && <span className="muted">{ev.note}</span>}
        </div>
      ))}
    </div>
  );
}

/** 종류별 저장된 필드(스키마에 있는 값만). */
function extraRows(n: AnyNode): [string, string][] {
  const rows: [string, string][] = [];
  switch (n.kind) {
    case 'tool':
      rows.push(['Tier', `Tier ${n.tier}`], ['상태', n.status]);
      if (n.defaultModel !== undefined) rows.push(['기본 모델', n.defaultModel]);
      break;
    case 'mcp-server':
      rows.push(['transport', n.transport]);
      if (n.command !== undefined) rows.push(['command', n.command]);
      if (n.args !== undefined && n.args.length > 0) rows.push(['args', n.args.join(' ')]);
      if (n.url !== undefined) rows.push(['url', n.url]);
      break;
    case 'plugin':
      if (n.version !== undefined) rows.push(['버전', n.version]);
      if (n.installScope !== undefined) rows.push(['installScope', n.installScope]);
      rows.push(['활성', n.enabled === 'unknown' ? '미지정' : n.enabled ? '예' : '아니오']);
      break;
    case 'hook-group':
      rows.push(['이벤트', n.event], ['관리 주체', n.managedBy], ['핸들러', `${n.handlerCount}개`]);
      break;
    case 'instruction':
      rows.push(['크기', `${n.bytes} bytes`], ['import', `${n.imports.length}개`]);
      break;
    case 'skill':
      if (n.hidden) rows.push(['숨김', '예']);
      if (n.lock?.source !== undefined) rows.push(['출처', n.lock.source]);
      break;
    case 'subagent':
      if (n.model !== undefined) rows.push(['모델', n.model]);
      break;
    case 'model-provider':
      if (n.modelIds.length > 0) rows.push(['모델', n.modelIds.join(', ')]);
      break;
  }
  return rows;
}

export function DetailPanel({ node, warnings, onClose }: { node: AnyNode | null; warnings: Warning[]; onClose: () => void }) {
  if (node === null) {
    return (
      <aside className="detail"><p className="muted">카드나 블록을 클릭하면 상세가 표시됩니다.</p></aside>
    );
  }
  const linked = warnings.filter((w) => node.warningIds.includes(w.id));
  return (
    <aside className="detail">
      <div className="detail-head">
        <h2>{node.name}</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </div>
      <dl className="detail-facts">
        <div>
          <dt>종류</dt>
          <dd>{KIND_LABELS[node.kind]}</dd>
        </div>
        {node.description !== undefined && (
          <div>
            <dt>설명</dt>
            <dd>{node.description}</dd>
          </div>
        )}
        {extraRows(node).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3>출처 ({node.occurrences.length}개)</h3>
      {node.occurrences.length === 0 ? (
        <p className="muted">없음</p>
      ) : (
        node.occurrences.map((o, i) => <OccurrenceRow key={i} o={o} />)
      )}
      <h3>연결된 경고 ({linked.length}개)</h3>
      {linked.length === 0 ? (
        <p className="muted">없음</p>
      ) : (
        <ul className="detail-warnings">
          {linked.map((w) => (
            <li key={w.id}>{WARNING_KIND_LABELS[w.kind]}: {w.message}</li>
          ))}
        </ul>
      )}
    </aside>
  );
}
