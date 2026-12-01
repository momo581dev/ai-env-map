/**
 * 플러그인 활성화(enabledPlugins)·마켓플레이스(known_marketplaces.json) 읽기.
 * registry(설치 목록)와 분리한 이유는 파일당 150줄 이하 유지다.
 * 읽기·파싱 실패는 조용히 건너뛴다(settings*.json 오류는 코어 스캔이 보고한다).
 */
import { join } from 'node:path';
import type { ScanScope } from '../../adapter';
import type { ScanContext } from '../../context';
import { parseJsonc } from '../../core/parsers';
import { sanitizeUrl } from '../../core/redact';

/** 마켓플레이스 출처 정보. */
export interface MarketplaceInfo {
  source?: string;
  repo?: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function asString(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined;
}

/**
 * 활성화 맵을 전역 → 프로젝트 → settings.local.json 순으로 병합한다.
 * 값이 boolean일 때만 반영하고, 읽기·파싱 실패는 건너뛴다.
 */
export async function readEnabled(ctx: ScanContext, scope: ScanScope): Promise<Record<string, boolean>> {
  const files = [join(ctx.home, '.claude', 'settings.json')];
  if (scope.kind === 'project') {
    files.push(join(scope.projectPath, '.claude', 'settings.json'));
    files.push(join(scope.projectPath, '.claude', 'settings.local.json'));
  }
  const out: Record<string, boolean> = {};
  for (const abs of files) {
    const res = await ctx.fs.readText(abs);
    if (!res.ok) continue;
    const parsed = parseJsonc(res.value);
    if (!parsed.ok || !isRecord(parsed.value)) continue;
    const enabled = parsed.value['enabledPlugins'];
    if (!isRecord(enabled)) continue;
    for (const [key, val] of Object.entries(enabled)) {
      if (typeof val === 'boolean') out[key] = val;
    }
  }
  return out;
}

/** repo가 URL이면 표시용으로 정제한다(userinfo·query 값 제거). */
function cleanRepo(v: string): string {
  return v.startsWith('http://') || v.startsWith('https://') ? sanitizeUrl(v) : v;
}

/**
 * ~/.claude/plugins/known_marketplaces.json에서 마켓별 출처를 읽는다.
 * 항목의 source가 객체({source, repo}) 또는 문자열, repo가 평평한 필드인 형태를 허용한다.
 */
export async function readMarketplaces(ctx: ScanContext): Promise<Record<string, MarketplaceInfo>> {
  const out: Record<string, MarketplaceInfo> = {};
  const abs = join(ctx.home, '.claude', 'plugins', 'known_marketplaces.json');
  const res = await ctx.fs.readText(abs);
  if (!res.ok) return out;
  const parsed = parseJsonc(res.value);
  if (!parsed.ok || !isRecord(parsed.value)) return out;
  for (const [market, val] of Object.entries(parsed.value)) {
    if (!isRecord(val)) continue;
    const info: MarketplaceInfo = {};
    const src = val['source'];
    if (isRecord(src)) {
      const source = asString(src['source']);
      if (source !== undefined) info.source = source;
      const repo = asString(src['repo']);
      if (repo !== undefined) info.repo = cleanRepo(repo);
    } else if (typeof src === 'string' && src !== '') {
      info.source = src;
    }
    if (info.repo === undefined) {
      const repo = asString(val['repo']);
      if (repo !== undefined) info.repo = cleanRepo(repo);
    }
    if (info.source !== undefined || info.repo !== undefined) out[market] = info;
  }
  return out;
}
