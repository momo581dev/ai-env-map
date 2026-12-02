/**
 * 컨테이너 실측 대기 훅(10단계).
 *
 * React Flow는 첫 렌더에서 부모 컨테이너 크기를 측정해 0×0이면
 * "React Flow parent container needs a width and a height" 경고를 낸다.
 * 컨테이너가 실측 가능한 크기가 됐을 때만 true를 돌려, 그때부터
 * React Flow를 렌더하게 하여 첫 렌더 경고를 없앤다.
 */
import { useEffect, useState, type RefObject } from 'react';

export function useContainerReady(ref: RefObject<HTMLElement | null>): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el === null || ready) return;
    if (el.clientWidth > 0 && el.clientHeight > 0) {
      setReady(true);
      return;
    }
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setReady(true);
        ro.disconnect();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, ready]);
  return ready;
}
