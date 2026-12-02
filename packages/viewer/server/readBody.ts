/**
 * POST 본문 읽기(10단계). 미들웨어에서만 쓴다.
 * 한도를 넘으면 reject한다. 이후 데이터는 버리고 연결은 미들웨어가
 * 413 응답(connection: close)으로 닫는다.
 */
import type { IncomingMessage } from 'node:http';

const BODY_LIMIT = 64 * 1024;

export function readBody(req: IncomingMessage, limit = BODY_LIMIT): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    let rejected = false;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      if (rejected) return;
      size += chunk.length;
      if (size > limit) {
        rejected = true;
        reject(new Error('body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!rejected) resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', reject);
  });
}
