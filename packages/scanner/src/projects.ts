/**
 * 프로젝트 선택 목록 후보 수집(design.md 7절 "프로젝트 선택").
 *
 * - Claude 부분(3단계): `~/.claude.json`의 projects 키 이름(경로)만 읽는다.
 *   파일 내용은 화이트리스트 키로만 투영하고 민감 키는 버린다(design.md 6절).
 * - Codex 부분(6단계): config.toml의 trust_level 경로.
 * - 경로만 읽고 존재 여부(lstat)를 붙여 돌려준다.
 */
import { join } from 'node:path';
import type { ProjectCandidate } from '@ai-env/schema';
import { parseJsonLarge } from './core/parsers';
import { tildify } from './core/paths';
import { createSafeFs } from './core/safe-fs';

/** ~/.claude.json 크기 상한(design.md 6절: 기본 2MB의 예외, 이 파일만 50MB). */
const CLAUDE_JSON_MAX_BYTES = 50 * 1024 * 1024;

/**
 * 프로젝트 후보 목록을 만든다.
 *
 * - `~/.claude.json`의 `projects` 키(절대경로)를 후보로 쓰고, 각 경로의
 *   존재 여부는 lstat로 확인한다. 다른 키는 읽지 않는다.
 * - Codex trust_level 경로는 6단계에서 추가한다.
 */
export async function listProjectCandidates(opts: { home: string }): Promise<ProjectCandidate[]> {
  const home = opts.home;
  const fs = createSafeFs();
  // symlink로 우회한 홈 경로도 `~`로 치환하기 위해 homeReal을 확인한다.
  const link = await fs.resolveLink(home);
  const homeReal = link.isSymlink && link.realPath !== undefined ? link.realPath : home;

  const candidates: ProjectCandidate[] = [];

  const claudeJsonAbs = join(home, '.claude.json');
  const res = await fs.readText(claudeJsonAbs, { maxBytes: CLAUDE_JSON_MAX_BYTES });
  if (res.ok) {
    const parsed = parseJsonLarge(res.value);
    // 파싱 실패·읽기 실패는 후보가 없는 것과 같다(오류 수집 대상이 아니다).
    if (parsed.ok) {
      const root = parsed.value;
      if (root !== null && typeof root === 'object' && !Array.isArray(root)) {
        const projects = (root as Record<string, unknown>)['projects'];
        if (projects !== null && typeof projects === 'object' && !Array.isArray(projects)) {
          for (const key of Object.keys(projects)) {
            // 키는 절대경로다. 절대경로가 아닌 키는 후보에서 제외한다.
            if (!key.startsWith('/')) continue;
            const exists = (await fs.lstat(key)) !== null;
            candidates.push({
              path: tildify(key, home, homeReal),
              exists,
              sources: ['claude-json'],
            });
          }
        }
      }
    }
  }

  // TODO(6단계): Codex config.toml의 trust_level 경로도 후보로 추가한다.

  candidates.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return candidates;
}
