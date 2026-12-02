/**
 * Vite dev 서버 API 미들웨어 플러그인(design.md 6절).
 *
 * - `/api/*`만 가로채고 나머지는 Vite(정적 파일·HMR)로 넘긴다.
 * - 검증·분기 로직은 server/handler.ts의 순수 함수(handleApi)가 담당한다.
 * - home은 os.homedir(), scan은 @ai-env/scanner의 runScan을 쓴다(로더는
 *   server/scanner-loader.ts). strictPort로 고정된 서버 포트는 Host·Origin
 *   검증 기준으로 쓴다.
 * - /api/open의 실제 opener(execFile('open', args))는 여기에서만 만든다.
 *   허용 경로 집합은 직전 스캔 결과에서 extractAllowedPaths로 만들어
 *   보관한다. 스캔이 겹치면 가장 최근에 시작한 스캔의 결과만 갱신한다
 *   (server/allowed-paths.ts, 리뷰 4).
 */
import { execFile } from 'node:child_process';
import { realpath as fsRealpath, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { createAllowedPathsStore } from './allowed-paths.ts';
import { handleApi, type ApiDeps } from './handler.ts';
import { readBody } from './readBody.ts';
import { loadScanner, type ScannerModule } from './scanner-loader.ts';

/** Node 헤더 값(중복 가능)을 첫 값으로 정규화한다. */
function headerValue(h: string | string[] | undefined): string | undefined {
  return Array.isArray(h) ? h[0] : h;
}

/** 실제 `open` 실행. 셸 문자열 없이 execFile에 인자 배열만 넘긴다. */
function systemOpener(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    execFile('open', args, (err) => (err === null ? resolve() : reject(err)));
  });
}

export function apiPlugin(): Plugin {
  return {
    name: 'ai-env-scan-api',
    configureServer(server) {
      const port = server.config.server.port ?? 5173;
      // dev:fixture 모드: AI_ENV_FIXTURE_HOME이 있으면 그 경로를 홈으로 스캔해
      // 실제 홈을 읽지 않는다(npm run dev:fixture가 준비한 픽스처 홈).
      const fixtureHome = process.env.AI_ENV_FIXTURE_HOME;
      const home = fixtureHome !== undefined && fixtureHome !== '' ? fixtureHome : homedir();
      // scanner 모듈 로드는 최초 1회만 이뤄지고, 이후 요청은 캐시된 로드를 쓴다.
      let scanner: Promise<ScannerModule> | undefined;
      let loaded: ScannerModule | undefined;
      // 직전 스캔 결과의 허용 경로 집합. 스캔 전이면 null(→ /api/open 409).
      const store = createAllowedPathsStore(home);
      const deps: ApiDeps = {
        home,
        port,
        isDirectory: async (p) => {
          try {
            return (await stat(p)).isDirectory();
          } catch {
            return false;
          }
        },
        scan: async (args) => {
          const seq = store.begin();
          try {
            loaded ??= await (scanner ??= loadScanner());
            const result = await loaded.runScan(args);
            store.commit(seq, result);
            return result;
          } catch (e) {
            // 로드·스캔 실패는 캐시하지 않는다: 다음 요청에서 다시 시도한다(리뷰 4).
            scanner = undefined;
            throw e;
          }
        },
        open: {
          home,
          allowedPaths: store.get,
          // scanner가 아직 로드 전이면 전부 거부로 본다(fail-closed).
          isDenied: (p) => (loaded !== undefined ? loaded.isDenied(p) : true),
          realpath: (p) => fsRealpath(p).catch(() => null),
          isDirectory: (p) =>
            stat(p)
              .then((s) => s.isDirectory())
              .catch(() => false),
          opener: systemOpener,
        },
      };

      server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: (e?: unknown) => void) => {
        const rawUrl = req.url ?? '';
        let pathname = '';
        try {
          pathname = new URL(rawUrl, `http://127.0.0.1:${port}`).pathname;
        } catch {
          next();
          return;
        }
        if (!pathname.startsWith('/api/')) {
          next();
          return;
        }
        try {
          // POST /api/open만 본문을 읽는다. 한도 초과는 413.
          let body: string | undefined;
          if (pathname === '/api/open' && (req.method ?? '').toUpperCase() === 'POST') {
            body = await readBody(req);
          }
          const out = await handleApi(
            {
              method: req.method ?? 'GET',
              url: rawUrl,
              host: headerValue(req.headers.host),
              origin: headerValue(req.headers.origin),
              contentType: headerValue(req.headers['content-type']),
              body,
            },
            deps,
          );
          res.statusCode = out.status;
          for (const [name, value] of Object.entries(out.headers)) {
            res.setHeader(name, value);
          }
          res.end(out.body);
        } catch (e) {
          const tooLarge = e instanceof Error && e.message === 'body too large';
          res.statusCode = tooLarge ? 413 : 500;
          res.setHeader('content-type', 'application/json; charset=utf-8');
          res.setHeader('cache-control', 'no-store');
          if (tooLarge) res.setHeader('connection', 'close');
          res.end(JSON.stringify({ error: tooLarge ? '본문이 너무 큽니다' : '요청 처리에 실패했습니다' }));
        }
      });
    },
  };
}
