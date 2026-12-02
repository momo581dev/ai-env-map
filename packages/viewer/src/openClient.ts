/**
 * POST /api/open 클라이언트 헬퍼(10단계).
 * 성공하면 null, 실패하면 사용자용 한국어 메시지를 돌려준다.
 */
export async function openPath(path: string, reveal = false): Promise<string | null> {
  let res: Response;
  try {
    res = await fetch('/api/open', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(reveal ? { path, reveal: true } : { path }),
    });
  } catch {
    return '요청에 실패했습니다. dev 서버가 실행 중인지 확인하세요.';
  }
  if (res.ok) return null;
  try {
    const parsed = (await res.json()) as { error?: unknown };
    if (typeof parsed.error === 'string' && parsed.error !== '') return parsed.error;
  } catch {
    // JSON이 아니면 상태 코드 문구를 쓴다.
  }
  return `파일 열기에 실패했습니다 (HTTP ${res.status})`;
}
