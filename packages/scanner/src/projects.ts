/**
 * 프로젝트 선택 목록 후보 수집(design.md 7절 "프로젝트 선택").
 *
 * - Claude 부분(3단계): `~/.claude.json`의 projects 키 이름(경로)만 읽는다.
 *   파일 내용은 화이트리스트 키로만 투영하고 민감 키는 버린다(design.md 6절).
 * - Codex 부분(6단계): `~/.codex/config.toml`의 `[projects."<경로>"]` 키와
 *   `trust_level`만 읽는다. 같은 경로 후보는 하나로 합쳐 sources를 모은다.
 */
import { join } from 'node:path';
import type { ProjectCandidate } from '@ai-env/schema';
import { parseJsonLarge, parseToml } from './core/parsers';
import { tildify } from './core/paths';
import { createSafeFs } from './core/safe-fs';

/** ~/.claude.json 크기 상한(design.md 6절: 기본 2MB의 예외, 이 파일만 50MB). */
const CLAUDE_JSON_MAX_BYTES = 50 * 1024 * 1024;

/**
 * 프로젝트 후보 목록을 만든다.
 *
 * - `~/.claude.json`의 `projects` 키(절대경로)를 후보로 쓰고, 각 경로의
 *   존재 여부는 lstat로 확인한다. 다른 키는 읽지 않는다.
 * - `~/.codex/config.toml`의 `[projects."<경로>"]` 키도 후보로 쓴다
 *   (sources 'codex-trust', trust_level). Claude 후보와 같은 경로면
 *   하나로 합쳐 sources를 모은다.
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

  // Codex(6단계): config.toml만 연다. [projects."<경로>"]의 키와 trust_level.
  const codexTomlAbs = join(home, '.codex', 'config.toml');
  const tomlRes = await fs.readText(codexTomlAbs);
  if (tomlRes.ok) {
    const parsed = parseToml(tomlRes.value);
    if (parsed.ok && parsed.value !== null && typeof parsed.value === 'object' && !Array.isArray(parsed.value)) {
      const projects = (parsed.value as Record<string, unknown>)['projects'];
      if (projects !== null && typeof projects === 'object' && !Array.isArray(projects)) {
        for (const key of Object.keys(projects)) {
          if (!key.startsWith('/')) continue;
          const entry = (projects as Record<string, unknown>)[key];
          const trust = entry !== null && typeof entry === 'object' && !Array.isArray(entry)
            ? (entry as Record<string, unknown>)['trust_level']
            : undefined;
          candidates.push({
            path: tildify(key, home, homeReal),
            exists: (await fs.lstat(key)) !== null,
            sources: ['codex-trust'],
            ...(typeof trust === 'string' && trust !== '' ? { trustLevel: trust } : {}),
          });
        }
      }
    }
  }

  // 같은 경로 후보는 하나로 합친다(sources 합집합, trustLevel은 먼저 채워진 쪽).
  const merged = new Map<string, ProjectCandidate>();
  for (const c of candidates) {
    const found = merged.get(c.path);
    if (!found) {
      merged.set(c.path, c);
      continue;
    }
    for (const s of c.sources) if (!found.sources.includes(s)) found.sources.push(s);
    if (found.trustLevel === undefined) found.trustLevel = c.trustLevel;
  }
  const out = [...merged.values()];
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}
