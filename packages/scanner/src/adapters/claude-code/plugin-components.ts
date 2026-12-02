/**
 * 플러그인 구성요소 수집 — skill·agents·commands 부분.
 * hooks·MCP 수집은 plugin-hooks.ts·plugin-mcp.ts가 담당한다(150줄 이하 유지용 분리).
 *
 * - 읽기·파싱 실패는 ScanError + parse-error 경고, ENOENT는 정상(없음)이다.
 * - agents 본문은 저장·탐지하지 않는다(design.md 6절). .md 파일만 센다.
 * - skills는 기본 skills/에 매니페스트 추가 경로를 더한다(3b).
 */
import { basename, join } from 'node:path';
import type { OriginBadge, ScopeKind } from '@ai-env/schema';
import type { AdapterOutput, ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { agentNodeId } from '../../core/ids';
import { parseFrontmatter } from '../../core/parsers';
import { toDisplay } from '../../core/paths';
import { scanSkillsDir } from '../../core/skills';
import type { PluginManifest } from './plugin-manifest';

const ADAPTER_ID = 'claude-code';

/** 구성요소 수집 함수들의 공통 인자. */
export interface PluginCompArgs {
  ctx: ScanContext;
  emitter: Emitter;
  /** 플러그인 카드 노드 ID(contains의 from). */
  pluginNodeId: string;
  pluginKey: string;
  installPathAbs: string;
  /** 매니페스트(기본 dirs·추가 skills·hooks/mcp 소스 포함). */
  manifest: PluginManifest;
  scope: ScopeKind;
  badge: OriginBadge;
}

/** 평범한 객체 판별. hook·MCP 수집 파일과 공유한다. */
export function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 다른 스캐너(skills 등)의 출력을 이 emitter로 흡수한다(중복 병합 포함). */
function mergeInto(emitter: Emitter, out: AdapterOutput): void {
  for (const node of out.nodes) emitter.addNode(node);
  for (const edge of out.edges) emitter.addEdge(edge);
  for (const warning of out.warnings) emitter.warn(warning);
  for (const error of out.errors) emitter.error(error);
}

/** plugin → 구성요소 contains + 구성요소 → plugin providedBy. */
export function linkPair(a: PluginCompArgs, to: string, file: string): void {
  a.emitter.addEdge({ kind: 'contains', from: a.pluginNodeId, to, confidence: 'confirmed', evidence: [{ file }] });
  a.emitter.addEdge({ kind: 'providedBy', from: to, to: a.pluginNodeId, confidence: 'confirmed', evidence: [{ file }] });
}

/**
 * 플러그인 skills 스캔. 기본 skills/에 매니페스트 추가 경로를 더한다.
 * scanSkillsDir이 plugin → skill contains를 넣고, providedBy를 추가한다.
 */
export async function collectSkills(a: PluginCompArgs): Promise<void> {
  const dirs = [join(a.installPathAbs, a.manifest.dirs.skills), ...a.manifest.extraSkills];
  for (const dirAbs of dirs) {
    const out = await scanSkillsDir(a.ctx, dirAbs, {
      owner: ADAPTER_ID,
      ownerNodeId: a.pluginNodeId,
      scope: a.scope,
      badge: a.badge,
      via: a.pluginKey,
    });
    mergeInto(a.emitter, out);
    for (const node of out.nodes) {
      const file = node.occurrences[0]?.path.path;
      if (file !== undefined) a.emitter.addEdge({ kind: 'providedBy', from: node.id, to: a.pluginNodeId, confidence: 'confirmed', evidence: [{ file }] });
    }
  }
}

/** 플러그인 agents/*.md → SubagentNode. frontmatter 메타만 읽고 본문은 쓰지 않는다. */
export async function collectAgents(a: PluginCompArgs): Promise<void> {
  const dirAbs = join(a.installPathAbs, a.manifest.dirs.agents);
  const dirRes = await a.ctx.fs.readDir(dirAbs);
  if (!dirRes.ok) {
    if (dirRes.error.code !== 'ENOENT') {
      a.emitter.error({ adapter: ADAPTER_ID, path: toDisplay(dirAbs, a.ctx), code: toScanErrorCode(dirRes.error.code), reason: `agents 디렉터리를 읽지 못했습니다 (${dirRes.error.reason})` });
    }
    return;
  }
  for (const entry of dirRes.value) {
    if (!entry.name.endsWith('.md') || (!entry.isFile && !entry.isSymlink)) continue;
    const fileAbs = join(dirAbs, entry.name);
    const fileDisplay = toDisplay(fileAbs, a.ctx);
    const res = await a.ctx.fs.readText(fileAbs);
    if (!res.ok) {
      if (res.error.code !== 'ENOENT') {
        a.emitter.error({ adapter: ADAPTER_ID, path: fileDisplay, code: toScanErrorCode(res.error.code), reason: `agents 파일을 읽지 못했습니다 (${res.error.reason})` });
      }
      continue;
    }
    const fm = parseFrontmatter(res.value);
    if (!fm.ok) {
      a.emitter.error({ adapter: ADAPTER_ID, path: fileDisplay, code: 'PARSE', reason: 'frontmatter를 해석하지 못했습니다' });
      a.emitter.warn({ kind: 'parse-error', severity: 'warning', message: `frontmatter를 해석하지 못했습니다: ${fileDisplay}`, nodeIds: [a.pluginNodeId], evidence: [{ file: fileDisplay }] });
    }
    const data = fm.ok ? fm.value.data : undefined;
    const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
    const name = str(data?.['name']) ?? basename(entry.name, '.md');
    const description = typeof data?.['description'] === 'string' ? data['description'].slice(0, 500) : undefined;
    const model = str(data?.['model']);
    const effort = str(data?.['effort']);
    const link = entry.isSymlink ? await a.ctx.fs.resolveLink(fileAbs) : undefined;
    const nodeId = agentNodeId(ADAPTER_ID, a.scope, a.pluginKey, name);
    a.emitter.addNode({
      id: nodeId,
      kind: 'subagent',
      name,
      ...(description !== undefined ? { description } : {}),
      owner: ADAPTER_ID,
      format: 'markdown',
      ...(model !== undefined ? { model } : {}),
      ...(effort !== undefined ? { effort } : {}),
      frontmatterKeys: data ? Object.keys(data).sort() : [],
      occurrences: [
        {
          tool: ADAPTER_ID,
          scope: a.scope,
          badge: a.badge,
          via: a.pluginKey,
          path: {
            path: fileDisplay,
            ...(link?.realPath !== undefined ? { realPath: toDisplay(link.realPath, a.ctx) } : {}),
            isSymlink: entry.isSymlink,
            ...(link?.isSymlink === true && link.raw !== undefined
              ? { linkTarget: link.raw.startsWith('/') ? toDisplay(link.raw, a.ctx) : link.raw }
              : {}),
          },
          evidence: [{ file: fileDisplay }],
        },
      ],
      warningIds: [],
    });
    linkPair(a, nodeId, fileDisplay);
  }
}

/** 매니페스트가 정한 commands 디렉터리 안 .md 파일 수. 없거나 읽지 못하면 undefined. */
export async function countCommands(a: PluginCompArgs): Promise<number | undefined> {
  const res = await a.ctx.fs.readDir(join(a.installPathAbs, a.manifest.dirs.commands));
  if (!res.ok) return undefined;
  return res.value.filter((e) => (e.isFile || e.isSymlink) && e.name.endsWith('.md')).length;
}
