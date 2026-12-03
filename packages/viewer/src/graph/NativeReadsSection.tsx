/**
 * 상세 패널 "기본 탐색 경로" 섹션(U5). nativeReadsOf가 만든 readsFrom 행을
 * 표시한다. rows가 없으면 아무것도 그리지 않는다. 기존 CSS 클래스만 쓴다.
 */
import type { NativeReadRow } from './nativeReads';
import { PathRow } from './PathRow';

function confidenceBadge(confidence: NativeReadRow['confidence']): string {
  return confidence === 'confirmed' ? '확정' : '가능';
}

function NativeReadRowView({ r }: { r: NativeReadRow }) {
  return (
    <div className="occurrence">
      <div className="badge-row">
        <span className="badge">
          {r.direction === 'reads' ? `→ ${r.otherName}` : `${r.otherName}이(가) 이 경로를 직접 읽음`}
        </span>
        <span className="badge">{confidenceBadge(r.confidence)}</span>
      </div>
      <PathRow displayPath={r.searchPath} />
    </div>
  );
}

/** 기본 탐색 경로 섹션. rows가 0개면 null(섹션 자체를 숨긴다). */
export function NativeReadsSection({ rows }: { rows: NativeReadRow[] }) {
  if (rows.length === 0) return null;
  return (
    <section>
      <h3>기본 탐색 경로 ({rows.length}개)</h3>
      {rows.map((r, i) => <NativeReadRowView key={`${r.edgeId}:${i}`} r={r} />)}
      <p className="muted">공식 문서의 기본 동작 기준입니다. 도구 버전·환경변수 설정은 확인하지 않습니다.</p>
    </section>
  );
}
