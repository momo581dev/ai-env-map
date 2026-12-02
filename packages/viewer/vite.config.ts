/**
 * viewer dev 서버 설정(design.md 6절).
 *
 * - `127.0.0.1`에만 바인딩하고 strictPort로 포트를 고정한다.
 *   미들웨어의 Host·Origin 검증 기준 포트와 일치시키기 위해서다.
 * - API 엔드포인트(/api/scan, /api/open)는 server/api-plugin이 받는다.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { apiPlugin } from './server/api-plugin.ts';

export default defineConfig({
  plugins: [react(), apiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
  },
});
