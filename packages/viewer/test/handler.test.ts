/**
 * handleApi 순수 함수 테스트.
 *
 * - scan 함수는 가짜 함수를 주입한다. 실제 홈·fixtures는 쓰지 않는다.
 * - Host·Origin 거부, 메서드·Content-Type 검사, project 검증, no-store를 확인한다.
 */
import { describe, expect, it } from 'vitest';
import { handleApi, type ApiDeps, type ApiRequest } from '../server/handler';

function makeDeps(overrides: Partial<ApiDeps> = {}): ApiDeps {
  return {
    home: '/tmp/fake-home',
    port: 5173,
    isDirectory: async () => true,
    scan: async () => ({ stats: { nodes: 0 } }),
    ...overrides,
  };
}

function req(overrides: Partial<ApiRequest> = {}): ApiRequest {
  return {
    method: 'GET',
    url: '/api/scan',
    host: '127.0.0.1:5173',
    ...overrides,
  };
}

async function scanCall(
  overrides: { req?: Partial<ApiRequest>; deps?: Partial<ApiDeps> } = {},
): Promise<{ status: number; calls: { home: string; project?: string }[] }> {
  const calls: { home: string; project?: string }[] = [];
  const deps = makeDeps({
    ...overrides.deps,
    scan: async (args) => {
      calls.push(args);
      return { stats: { nodes: 0 } };
    },
  });
  const res = await handleApi(req(overrides.req), deps);
  return { status: res.status, calls };
}

describe('handleApi 공통 규칙', () => {
  it('Host가 127.0.0.1:<port> 또는 localhost:<port>가 아니면 403', async () => {
    const deps = makeDeps();
    for (const host of ['evil.example:5173', '127.0.0.1:9999', '127.0.0.1', 'localhost:5174']) {
      const res = await handleApi(req({ host }), deps);
      expect(res.status, host).toBe(403);
    }
    const noHost = await handleApi(req({ host: undefined }), deps);
    expect(noHost.status).toBe(403);
  });

  it('Origin이 있으면 같은 출처만 허용하고 아니면 403', async () => {
    const deps = makeDeps();
    for (const origin of ['http://evil.example', 'http://127.0.0.1:9999', 'https://localhost:5173']) {
      const res = await handleApi(req({ origin }), deps);
      expect(res.status, origin).toBe(403);
    }
    for (const origin of ['http://127.0.0.1:5173', 'http://localhost:5173']) {
      const res = await handleApi(req({ origin }), deps);
      expect(res.status, origin).toBe(200);
    }
  });

  it('Origin 헤더가 없으면 통과한다', async () => {
    const { status } = await scanCall();
    expect(status).toBe(200);
  });

  it('모든 응답에 Cache-Control: no-store가 있다', async () => {
    const deps = makeDeps();
    const ok = await handleApi(req(), deps);
    expect(ok.headers['cache-control']).toBe('no-store');
    const forbidden = await handleApi(req({ host: 'evil.example:5173' }), deps);
    expect(forbidden.headers['cache-control']).toBe('no-store');
  });

  it('알 수 없는 경로는 404', async () => {
    const res = await handleApi(req({ url: '/api/other' }), makeDeps());
    expect(res.status).toBe(404);
  });
});

describe('/api/scan', () => {
  it('정상 GET은 200이고 스캔 결과 JSON을 돌려준다', async () => {
    const res = await handleApi(req(), makeDeps());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(JSON.parse(res.body)).toEqual({ stats: { nodes: 0 } });
  });

  it('GET 외 메서드는 405', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'HEAD']) {
      const { status, calls } = await scanCall({ req: { method } });
      expect(status, method).toBe(405);
      expect(calls).toHaveLength(0);
    }
  });

  it('project 쿼리가 없으면 project 없이 스캔한다', async () => {
    const { calls } = await scanCall();
    expect(calls).toEqual([{ home: '/tmp/fake-home', project: undefined }]);
  });

  it('project가 절대경로가 아니면 400이고 스캔하지 않는다', async () => {
    const { status, calls } = await scanCall({ req: { url: '/api/scan?project=relative/path' } });
    expect(status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('project가 존재하는 디렉터리가 아니면 400이고 스캔하지 않는다', async () => {
    const { status, calls } = await scanCall({
      req: { url: '/api/scan?project=/tmp/not-exists-dir' },
      deps: { isDirectory: async () => false },
    });
    expect(status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('project가 존재하는 디렉터리면 스캔에 전달된다', async () => {
    const dir = '/tmp/fake-project';
    const { status, calls } = await scanCall({
      req: { url: `/api/scan?project=${encodeURIComponent(dir)}` },
      deps: { isDirectory: async (p) => p === dir },
    });
    expect(status).toBe(200);
    expect(calls).toEqual([{ home: '/tmp/fake-home', project: dir }]);
  });

  it('scan 함수가 예외를 던지면 500', async () => {
    const deps = makeDeps({ scan: async () => { throw new Error('internal'); } });
    const res = await handleApi(req(), deps);
    expect(res.status).toBe(500);
    expect(JSON.parse(res.body).error).not.toContain('internal');
  });
});

describe('/api/open', () => {
  it('POST+application/json이면 501 (구현은 10단계)', async () => {
    const res = await handleApi(
      req({ method: 'POST', url: '/api/open', contentType: 'application/json' }),
      makeDeps(),
    );
    expect(res.status).toBe(501);
  });

  it('POST가 아니면 405', async () => {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const res = await handleApi(
        req({ method, url: '/api/open', contentType: 'application/json' }),
        makeDeps(),
      );
      expect(res.status, method).toBe(405);
    }
  });

  it('POST여도 application/json이 아니면 415', async () => {
    for (const contentType of [undefined, 'text/plain', 'application/x-www-form-urlencoded']) {
      const res = await handleApi(req({ method: 'POST', url: '/api/open', contentType }), makeDeps());
      expect(res.status, contentType ?? '(none)').toBe(415);
    }
  });

  it('charset 파라미터가 붙은 application/json도 허용한다', async () => {
    const res = await handleApi(
      req({ method: 'POST', url: '/api/open', contentType: 'application/json; charset=utf-8' }),
      makeDeps(),
    );
    expect(res.status).toBe(501);
  });
});
