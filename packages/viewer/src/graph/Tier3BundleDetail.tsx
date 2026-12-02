/**
 * 묶음 카드(공유 skill 링크만 있는 도구) 상세 패널(10단계 보강).
 *
 * - 묶음 카드는 스캔 노드가 아니라 tier3Profile에서 만든 가상 그룹이므로
 *   DetailPanel 대신 이 컴포넌트를 렌더링한다.
 * - 묶인 도구 목록과 각 루트 경로를 표시한다. 파일 열기·Finder 버튼은
 *   PathRow를 재사용하며 허용 경로 판정은 기존 규칙(서버 몫) 그대로다.
 */
import type { Tier3BundleInfo } from './tier3Bundle';
import { PathRow } from './PathRow';

export function Tier3BundleDetail({ bundle, onClose }: { bundle: Tier3BundleInfo; onClose: () => void }) {
  return (
    <aside className="detail">
      <div className="detail-head">
        <h2>{`공유 skill 링크만 있는 도구 ${bundle.tools.length}개`}</h2>
        <button type="button" onClick={onClose}>닫기</button>
      </div>
      <dl className="detail-facts">
        <div>
          <dt>대상 저장소</dt>
          <dd>{bundle.storeName}</dd>
        </div>
      </dl>
      <h3>묶인 도구 ({bundle.tools.length}개)</h3>
      {bundle.tools.map((t) => (
        <div key={t.id} className="occurrence">
          <div className="badge-row">
            <span className="badge">{t.name}</span>
            <span className="badge">skill {t.skills}개</span>
          </div>
          {t.root !== '' && <PathRow label="루트" displayPath={t.root} />}
        </div>
      ))}
    </aside>
  );
}
