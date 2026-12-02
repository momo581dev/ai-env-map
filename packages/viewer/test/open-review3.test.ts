/**
 * /api/open 리뷰 반영 테스트(3b·7번 항목).
 *
 * - 거부 이름 파일 경로는 허용 집합에 있어도 403이다(real isDenied 사용).
 * - symlink 원문 상대경로(`../x`) 요청은 403이다.
 * - 요청·집합 모두 정규화 절대경로 기준이다(`~/a/../b`는 `~/b`와 같다).
 * - opener는 가짜 함수다. 실제 open 실행·실제 홈 접근은 금지다.
 */
import { describe, expect, it } from 'vitest';
import { isDenied } from '@ai-env/scanner';
import { handleOpen, normalizeOpenPath, type OpenDeps } from '../server/open';

const HOME = '/home/fake-user';
const ABS = '/tmp/fake-abs';

function makeDeps(overrides: Partial<{ allowed: string[]; real: (p: string) => string | null }> = {}): { deps: OpenDeps; calls: string[][] } {
  const allowed = new Set((overrides.allowed ?? ['~/.fake/a.md']).map((p) => normalizeOpenPath(p, HOME)));
  const calls: string[][] = [];
  const real = overrides.real;
  const deps: OpenDeps = {
    home: HOME,
    allowedPaths: () => allowed,
    isDirectory: async () => false,
    isDenied,
    ...(real !== undefined ? { realpath: async (p: string) => real(p) } : {}),
    opener: async (args) => {
      calls.push(args);
    },
  };
  return { deps, calls };
}

describe('handleOpen 거부 목록 재검사(리뷰 3b)', () => {
  it('거부 이름 파일 경로는 허용 집합에 있어도 403이고 opener를 호출하지 않는다', async () => {
    const { deps, calls } = makeDeps({ allowed: ['~/.fake/creds.json'] });
    const res = await handleOpen('{"path":"~/.fake/creds.json"}', deps);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('realpath가 거부 대상에 닿으면 403이고 opener를 호출하지 않는다', async () => {
    const { deps, calls } = makeDeps({
      allowed: ['~/.fake/link.md'],
      real: (p) => (p === `${HOME}/.fake/link.md` ? `${HOME}/.fake/creds.json` : null),
    });
    const res = await handleOpen('{"path":"~/.fake/link.md"}', deps);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('realpath가 거부 대상이 아니면 그대로 열린다', async () => {
    const { deps, calls } = makeDeps({
      allowed: ['~/.fake/link.md'],
      real: () => `${HOME}/.fake/real.md`,
    });
    const res = await handleOpen('{"path":"~/.fake/link.md"}', deps);
    expect(res.status).toBe(200);
    expect(calls).toEqual([['-t', `${HOME}/.fake/link.md`]]);
  });
});

describe('handleOpen 정규화·범위(리뷰 7)', () => {
  it('요청 경로도 정규화한다: ~/x/../a.md 는 ~/a.md 와 같은 경로다', async () => {
    const { deps, calls } = makeDeps({ allowed: ['~/.fake/a.md'] });
    const res = await handleOpen('{"path":"~/.fake/x/../a.md"}', deps);
    expect(res.status).toBe(200);
    expect(calls).toEqual([['-t', `${HOME}/.fake/a.md`]]);
  });

  it('스캔 출력에 등장한 홈 밖 절대경로는 허용된다', async () => {
    const { deps, calls } = makeDeps({ allowed: [`${ABS}/imports.md`] });
    const res = await handleOpen(`{"path":"${ABS}/imports.md"}`, deps);
    expect(res.status).toBe(200);
    expect(calls).toEqual([['-t', `${ABS}/imports.md`]]);
  });

  it('상대경로(symlink 원문 ../x) 요청은 403이고 opener를 호출하지 않는다', async () => {
    const { deps, calls } = makeDeps();
    const res = await handleOpen('{"path":"../x"}', deps);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });
});
