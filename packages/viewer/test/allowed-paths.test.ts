/**
 * 허용 경로 집합 스토어 테스트(리뷰 4: 스캔 겹침).
 * 옛 스캔이 늦게 끝나도 집합을 덮어쓰지 않고, 가장 최근에 시작한 스캔의
 * 결과만 갱신에 반영되는지 확인한다. 스캔 결과는 가짜 객체다.
 */
import { describe, expect, it } from 'vitest';
import { createAllowedPathsStore } from '../server/allowed-paths';

const HOME = '/home/fake-user';
const OLD = { nodes: [{ kind: 'tool', roots: ['~/.fake/old-root'] }] };
const NEW = { nodes: [{ kind: 'tool', roots: ['~/.fake/new-root'] }] };

describe('createAllowedPathsStore', () => {
  it('스캔 전에는 null이고 최근 스캔 결과로 갱신된다', () => {
    const store = createAllowedPathsStore(HOME);
    expect(store.get()).toBeNull();
    store.commit(store.begin(), NEW);
    expect(store.get()).toEqual(new Set([`${HOME}/.fake/new-root`]));
  });

  it('옛 스캔이 늦게 끝나면 allowedPaths를 갱신하지 않는다', () => {
    const store = createAllowedPathsStore(HOME);
    const oldSeq = store.begin();
    const newSeq = store.begin(); // 두 번째 스캔이 먼저 끝났다.
    store.commit(newSeq, NEW);
    store.commit(oldSeq, OLD); // 늦게 끝난 옛 스캔.
    expect(store.get()).toEqual(new Set([`${HOME}/.fake/new-root`]));
  });

  it('홈 기준으로 정규화된 절대경로를 담는다', () => {
    const store = createAllowedPathsStore(HOME);
    store.commit(store.begin(), { nodes: [{ path: { path: '~/.fake/x/../a.md' } }] });
    expect(store.get()).toEqual(new Set([`${HOME}/.fake/a.md`]));
  });
});
