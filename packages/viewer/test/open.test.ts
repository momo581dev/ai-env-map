/**
 * /api/open 순수 로직 테스트(10단계).
 * opener는 가짜 함수로 호출 인자만 기록한다. 실제 open 실행은 금지다.
 * 경로는 '~/.fake/...' 같은 평범한 가짜 경로만 쓴다.
 */
import { describe, expect, it } from 'vitest';
import { isDenied } from '@ai-env/scanner';
import { expandTilde, extractAllowedPaths, handleOpen, normalizeOpenPath, parseOpenBody, type OpenDeps } from '../server/open';

const HOME = '/home/fake-user';

function makeOpenDeps(
  overrides: Partial<{ allowed: Set<string> | null; dirs: string[]; fail: boolean }> = {},
): { deps: OpenDeps; calls: string[][] } {
  const allowed =
    overrides.allowed !== undefined ? overrides.allowed : new Set(['~/.fake/a.md', '~/.fake-dir'].map((p) => normalizeOpenPath(p, HOME)));
  const calls: string[][] = [];
  const deps: OpenDeps = {
    home: HOME,
    allowedPaths: () => allowed,
    isDirectory: async (p) => (overrides.dirs ?? ['~/.fake-dir'.replace('~', HOME)]).includes(p),
    isDenied,
    opener: async (args) => {
      if (overrides.fail) throw new Error('spawn failed');
      calls.push(args);
    },
  };
  return { deps, calls };
}

describe('parseOpenBody', () => {
  it('정상 본문을 파싱하고 형식 오류는 null을 돌려준다', () => {
    expect(parseOpenBody('{"path":"~/.fake/a.md"}')).toEqual({ path: '~/.fake/a.md' });
    expect(parseOpenBody('{"path":"~/.fake/a.md","reveal":true}')).toEqual({ path: '~/.fake/a.md', reveal: true });
    for (const bad of [undefined, '', 'not json', '"~/.fake/a.md"', '[]', '{}', '{"path":""}', '{"path":42}', '{"path":"~/.fake/a.md","reveal":"yes"}']) {
      expect(parseOpenBody(bad), bad).toBeNull();
    }
  });
});
describe('expandTilde', () => {
  it('~ 와 ~/ 를 홈 절대경로로 되돌린다', () => {
    expect(expandTilde('~', HOME)).toBe(HOME);
    expect(expandTilde('~/.fake/a.md', HOME)).toBe(`${HOME}/.fake/a.md`);
  });

  it('다른 문자열은 그대로 둔다', () => {
    expect(expandTilde('/abs/path', HOME)).toBe('/abs/path');
    expect(expandTilde('~other/x', HOME)).toBe('~other/x');
  });
});

describe('extractAllowedPaths', () => {
  const result = {
    nodes: [
      {
        kind: 'tool',
        roots: ['~/.fake-tool'],
        occurrences: [
          {
            path: { path: '~/.fake/a.md', realPath: '~/.fake/real.md', linkTarget: '~/.fake/target' },
            evidence: [{ file: '~/.fake/cfg.json', line: 3 }],
          },
        ],
      },
      {
        kind: 'skill',
        realPath: 'not-a-display-path',
        imports: [{ raw: '@x', resolved: '/tmp/fake-abs/imports.md', missing: false }],
      },
    ],
    warnings: [{ evidence: [{ file: '~/.fake/warn.json' }] }],
    errors: [{ adapter: 'codex', path: '~/.fake/broken.toml', code: 'PARSE' }],
  };

  it('경로 키 아래 DisplayPath·절대경로를 정규화해 모은다. errors는 모으지 않는다', () => {
    expect(extractAllowedPaths(result, HOME)).toEqual(
      new Set([
        `${HOME}/.fake-tool`,
        `${HOME}/.fake/a.md`,
        `${HOME}/.fake/real.md`,
        `${HOME}/.fake/target`,
        `${HOME}/.fake/cfg.json`,
        '/tmp/fake-abs/imports.md',
        `${HOME}/.fake/warn.json`,
      ]),
    );
  });

  it('DisplayPath·절대경로가 아닌 문자열(상대경로 등)은 모으지 않는다', () => {
    expect(extractAllowedPaths({ nodes: [{ path: { path: '~other' } }] }, HOME)).toEqual(new Set());
    expect(extractAllowedPaths({ nodes: [{ path: { linkTarget: '../x' } }] }, HOME)).toEqual(new Set());
    expect(extractAllowedPaths({ errors: [{ path: '~/.fake/broken.toml' }] }, HOME)).toEqual(new Set());
    expect(extractAllowedPaths(null, HOME)).toEqual(new Set());
  });
});

describe('handleOpen', () => {
  it('본문 형식 오류는 400이고 opener를 호출하지 않는다', async () => {
    const { deps, calls } = makeOpenDeps();
    for (const body of [undefined, '', 'oops', '[]', '{"path":""}', '{"reveal":true}']) {
      const res = await handleOpen(body, deps);
      expect(res.status, body).toBe(400);
    }
    expect(calls).toHaveLength(0);
  });

  it('스캔 전(allowed null)은 409', async () => {
    const { deps, calls } = makeOpenDeps({ allowed: null });
    const res = await handleOpen('{"path":"~/.fake/a.md"}', deps);
    expect(res.status).toBe(409);
    expect(calls).toHaveLength(0);
  });

  it('허용 집합 밖 경로는 403', async () => {
    const { deps, calls } = makeOpenDeps();
    const res = await handleOpen('{"path":"~/.fake/elsewhere.md"}', deps);
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it('허용 집합 내 파일은 open -t 인자 배열로 열린다', async () => {
    const { deps, calls } = makeOpenDeps({ dirs: [] });
    const res = await handleOpen('{"path":"~/.fake/a.md"}', deps);
    expect(res.status).toBe(200);
    expect(calls).toEqual([['-t', `${HOME}/.fake/a.md`]]);
  });

  it('디렉터리는 open -R 인자 배열로 열린다', async () => {
    const { deps, calls } = makeOpenDeps();
    const res = await handleOpen('{"path":"~/.fake-dir"}', deps);
    expect(res.status).toBe(200);
    expect(calls).toEqual([['-R', `${HOME}/.fake-dir`]]);
  });

  it('reveal=true면 파일이라도 open -R', async () => {
    const { deps, calls } = makeOpenDeps({ dirs: [] });
    const res = await handleOpen('{"path":"~/.fake/a.md","reveal":true}', deps);
    expect(res.status).toBe(200);
    expect(calls).toEqual([['-R', `${HOME}/.fake/a.md`]]);
  });

  it('opener 실패는 500이고 원인 원문을 노출하지 않는다', async () => {
    const { deps } = makeOpenDeps({ dirs: [], fail: true });
    const res = await handleOpen('{"path":"~/.fake/a.md"}', deps);
    expect(res.status).toBe(500);
    expect(res.body).not.toContain('spawn failed');
  });
});
