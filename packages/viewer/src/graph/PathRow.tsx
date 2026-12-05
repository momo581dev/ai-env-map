/**
 * 경로 한 줄 + 파일 열기 버튼(DetailPanel·Tier3BundleDetail 공용).
 *
 * "파일 열기"(open -t)·"Finder에서 보기"(open -R)는 POST /api/open으로
 * 열리며 허용 경로 판정은 서버 몫이다(직전 스캔 결과 경로만 허용).
 * 실패 메시지는 인라인으로 보인다.
 */
import { useState } from 'react';
import { openPath } from '../openClient';
import { isStaticMode } from '../staticData';

export function PathRow({ label, displayPath }: { label?: string; displayPath: string }) {
  const [error, setError] = useState<string | null>(null);
  const staticMode = isStaticMode();
  const run = (reveal: boolean) => {
    void openPath(displayPath, reveal).then(setError);
  };
  return (
    <div className="detail-row">
      {label !== undefined && <span className="detail-key">{label}</span>}
      <code className="mono">{displayPath}</code>
      {!staticMode && (
        <span className="path-actions">
          <button type="button" onClick={() => run(false)}>파일 열기</button>
          <button type="button" onClick={() => run(true)}>Finder에서 보기</button>
        </span>
      )}
      {error !== null && <span className="detail-error">{error}</span>}
    </div>
  );
}
