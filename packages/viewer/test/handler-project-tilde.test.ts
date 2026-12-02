/**
 * /api/scan project 쿼리의 `~` 확장 테스트(handler.ts 순수 함수).
 *
 * - 가짜 home과 가짜 isDirectory만 주입한다. 실제 홈·fixtures는 쓰지 않는다.
 * - `~user`(다른 사용자 홈)는 지원하지 않는다.
 */
import { describe, expect, it } from 'vitest';
import { handleApi, type ApiDeps, type ApiRequest } from '../server/handler';

const HOME = '/tmp/fake-home';

function makeDeps(overrides: Partial<ApiDeps> = {}): ApiDeps {
  return {
    home: HOME,
    port: 5173,
    isDirectory: async () => true,
    scan: async () => ({ stats: { nodes: 0 } }),
    ...overrides,
  };
}

async function scanCall(
  project: string,
  deps: Partial<ApiDeps> = {},
): Promise<{ status: number; calls: { home: string; project?: string }[] }> {
  const calls: { home: string; project?: string }[] = [];
  const request: ApiRequest = {
    method: 'GET',
    url: `/api/scan?project=${encodeURIComponent(project)}`,
    host: '127.0.0.1:5173',
  };
  const res = await handleApi(
    request,
    makeDeps({
      ...deps,
      scan: async (args) => {
        calls.push(args);
        return { stats: { nodes: 0 } };
      },
    }),
  );
  return { status: res.status, calls };
}

describe('/api/scan project `~` 확장', () => {
  it('~/proj은 deps.home으로 확장해 200이고 확장 경로를 스캔에 전달한다', async () => {
    const target = `${HOME}/proj`;
    const { status, calls } = await scanCall('~/proj', { isDirectory: async (p) => p === target });
    expect(status).toBe(200);
    expect(calls).toEqual([{ home: HOME, project: target }]);
  });

  it('~ 단독은 home 자체로 확장한다', async () => {
    const { status, calls } = await scanCall('~', { isDirectory: async (p) => p === HOME });
    expect(status).toBe(200);
    expect(calls).toEqual([{ home: HOME, project: HOME }]);
  });

  it('~other/x(다른 사용자 홈)는 400이고 스캔하지 않는다', async () => {
    const { status, calls } = await scanCall('~other/x');
    expect(status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('~/../..는 resolve로 정규화하고 isDirectory 결과에 따른다', async () => {
    const resolved = '/';
    const ok = await scanCall('~/../..', { isDirectory: async (p) => p === resolved });
    expect(ok.status).toBe(200);
    expect(ok.calls).toEqual([{ home: HOME, project: resolved }]);
    const notDir = await scanCall('~/../..', { isDirectory: async () => false });
    expect(notDir.status).toBe(400);
    expect(notDir.calls).toHaveLength(0);
  });
});
