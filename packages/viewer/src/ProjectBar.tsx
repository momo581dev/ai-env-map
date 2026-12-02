/**
 * 프로젝트 선택 바(10단계, design.md 7절).
 *
 * - 경로 입력 + 적용 → /api/scan?project=<경로>.
 * - 최근 경로는 localStorage에 몇 개까지 저장한다(try/catch로 실패해도 동작).
 * - "전역 보기" 버튼으로 project 없이 돌아간다.
 */
import { useState, type FormEvent } from 'react';

const RECENTS_KEY = 'ai-env-map:recent-projects:v1';
const RECENTS_MAX = 5;

/** `/` 절대경로 또는 `~`·`~/…` 입력인지. 확장은 서버가 한다. */
function isProjectPath(path: string): boolean {
  return path.startsWith('/') || path === '~' || path.startsWith('~/');
}

export function loadRecentProjects(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENTS_KEY);
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is string => typeof p === 'string' && isProjectPath(p));
  } catch {
    return [];
  }
}

/** 새 경로를 맨 앞으로 넣고 최대 5개로 잘라 저장한 뒤 목록을 돌려준다. */
export function saveRecentProject(path: string): string[] {
  const next = [path, ...loadRecentProjects().filter((p) => p !== path)].slice(0, RECENTS_MAX);
  try {
    window.localStorage.setItem(RECENTS_KEY, JSON.stringify(next));
  } catch {
    // 저장 실패해도 동작한다(요청 자체는 계속 보내진다).
  }
  return next;
}

export function ProjectBar({
  onApply,
  currentProject,
  appliedProject,
}: {
  onApply: (project: string | undefined) => void;
  /** 스캔 결과의 표시 경로(`~/…`). 라벨·전역 보기 판정에 쓴다. */
  currentProject?: string;
  /** 사용자가 입력한 경로 문자열 그대로(/… 또는 ~/…). 적용 버튼 비활성 비교에 쓴다. */
  appliedProject?: string;
}) {
  const [input, setInput] = useState('');
  const [recents, setRecents] = useState<string[]>(() => loadRecentProjects());
  const [message, setMessage] = useState<string | null>(null);

  const apply = (project: string | undefined, remember: boolean) => {
    setMessage(null);
    onApply(project);
    if (remember && project !== undefined) setRecents(saveRecentProject(project));
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const path = input.trim();
    if (path === '') {
      apply(undefined, false);
      return;
    }
    if (!isProjectPath(path)) {
      setMessage('절대경로(/…) 또는 ~/… 경로를 입력하세요');
      return;
    }
    apply(path, true);
    setInput('');
  };

  return (
    <section className="project-bar">
      <form className="project-form" onSubmit={submit}>
        <input
          type="text"
          className="project-input"
          placeholder="프로젝트 경로 (예: ~/code/my-app) — 비우면 전역"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          aria-label="프로젝트 경로"
        />
        <button type="submit" disabled={input.trim() === appliedProject}>
          적용
        </button>
        <button type="button" onClick={() => apply(undefined, false)} disabled={currentProject === undefined}>
          전역 보기
        </button>
      </form>
      {message !== null && <span className="detail-error">{message}</span>}
      {recents.length > 0 && (
        <div className="recent-row">
          <span className="filter-title">최근</span>
          {recents.map((p) => (
            <button key={p} type="button" className="recent-chip" onClick={() => apply(p, false)}>
              {p}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
