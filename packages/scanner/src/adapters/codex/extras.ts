/**
 * Codex 부가 항목(6단계): skills·plugins·AGENTS.md.
 * (hooks.json 파싱은 150줄 제한 때문에 index.ts에 둔다.)
 *
 * - skills: `~/.codex/skills`(includeHidden) + `.system/` 하위 재스캔(결과는
 *   hidden true 강제). `.system` 자체는 SKILL.md가 없어 노드가 없다.
 * - plugins: `[plugins."<name>@<market>"]`. 활성 버전은 캐시 버전 디렉터리 중
 *   semver 최고 버전이며 plugin.json이 있으면 description·version만 담는다.
 * - AGENTS.md: readInstruction(role 'agents-md') 위임.
 */
import { join } from 'node:path';
import type { OriginBadge, PluginNode, ScopeKind } from '@ai-env/schema';
import type { AdapterOutput, ScanContext } from '../../context';
import type { Emitter } from '../../core/emitter';
import { toScanErrorCode } from '../../core/errors';
import { pluginNodeId, toolNodeId } from '../../core/ids';
import { readInstruction } from '../../core/instructions';
import { toDisplay } from '../../core/paths';
import { parseJsonc } from '../../core/parsers';
import { scanSkillsDir } from '../../core/skills';
import { compareVersions } from '../../core/semver';
import { tomlHeaderLine, type CodexConfig } from './config';

const ADAPTER_ID = 'codex' as const;
const TOOL_NODE_ID = toolNodeId(ADAPTER_ID);
const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;

/** 다른 스캐너(skills)의 출력을 이 emitter로 흡수한다. */
function absorb(emitter: Emitter, out: AdapterOutput): void {
  for (const n of out.nodes) emitter.addNode(n);
  for (const e of out.edges) emitter.addEdge(e);
  for (const w of out.warnings) emitter.warn(w);
  for (const e of out.errors) emitter.error(e);
}

/** ENOENT가 아닌 읽기 실패만 ScanError로 남긴다. */
function readFail(emitter: Emitter, display: string, code: string, reason: string): void {
  if (code !== 'ENOENT') emitter.error({ adapter: ADAPTER_ID, path: display, code: toScanErrorCode(code), reason });
}

/** skills: skillsDir(includeHidden) + `.system/` 하위 재스캔(hidden true 강제). */
export async function scanCodexSkills(
  ctx: ScanContext, emitter: Emitter, skillsDir: string, scope: ScopeKind, badge: OriginBadge,
): Promise<number> {
  const opts = { owner: ADAPTER_ID, ownerNodeId: TOOL_NODE_ID, scope, badge };
  const main = await scanSkillsDir(ctx, skillsDir, { ...opts, includeHidden: true });
  absorb(emitter, main);
  let count = main.nodes.filter((n) => n.kind === 'skill').length;
  const sysDir = join(skillsDir, '.system');
  if (!(await ctx.fs.lstat(sysDir))) return count;
  const sys = await scanSkillsDir(ctx, sysDir, opts);
  // `.system/`은 컨테이너 폴더이므로 그 안의 skill은 숨김으로 표시한다.
  for (const n of sys.nodes) emitter.addNode(n.kind === 'skill' ? { ...n, hidden: true } : n);
  for (const e of sys.edges) emitter.addEdge(e);
  for (const w of sys.warnings) emitter.warn(w);
  // `.system` 재스캔의 오류도 결과에 합친다(ENOENT는 scanSkillsDir에서 이미 무시됨).
  for (const e of sys.errors) emitter.error(e);
  return count + sys.nodes.filter((n) => n.kind === 'skill').length;
}

/** `[plugins."<key>"]` → PluginNode. 활성 버전은 semver 최고 버전 디렉터리다. */
export async function scanCodexPlugins(
  ctx: ScanContext, emitter: Emitter, cfg: CodexConfig, scope: ScopeKind, badge: OriginBadge,
): Promise<number> {
  const plugins = cfg.value['plugins'];
  if (!isRecord(plugins)) return 0;
  const marketplaces = isRecord(cfg.value['marketplaces']) ? cfg.value['marketplaces'] : undefined;
  let count = 0;
  for (const key of Object.keys(plugins).sort()) {
    const decl = plugins[key];
    if (!isRecord(decl)) continue;
    const at = key.lastIndexOf('@');
    const name = at > 0 ? key.slice(0, at) : key;
    const market = at > 0 ? key.slice(at + 1) : undefined;
    const enabled = typeof decl['enabled'] === 'boolean' ? decl['enabled'] : undefined;

    // 활성 버전: cache/<market>/<name>/ 아래 semver 최고 버전 디렉터리의 plugin.json.
    const cacheDir = market !== undefined ? join(ctx.home, '.codex', 'plugins', 'cache', market, name) : undefined;
    const dirRes = cacheDir !== undefined ? await ctx.fs.readDir(cacheDir) : undefined;
    const versions = dirRes?.ok ? dirRes.value.filter((e) => e.isDirectory).map((e) => e.name).sort((a, b) => compareVersions(a, b)) : [];
    const active = versions.at(-1);
    let description: string | undefined;
    let version: string | undefined;
    let manifestAbs: string | undefined;
    if (cacheDir !== undefined && active !== undefined) {
      const jsonAbs = join(cacheDir, active, '.codex-plugin', 'plugin.json');
      const res = await ctx.fs.readText(jsonAbs);
      const parsed = res.ok ? parseJsonc(res.value) : undefined;
      if (parsed?.ok && isRecord(parsed.value)) {
        description = asString(parsed.value['description'])?.slice(0, 500);
        version = asString(parsed.value['version']);
        manifestAbs = jsonAbs;
      }
    }
    const mkt = market !== undefined && marketplaces !== undefined && isRecord(marketplaces[market]) ? marketplaces[market] : undefined;
    const line = tomlHeaderLine(cfg.text, `[plugins."${key}"]`);
    const evidence = { file: cfg.display, keyPath: `plugins.${key}`, ...(line !== undefined ? { line } : {}) };
    const node: PluginNode = {
      id: pluginNodeId(ADAPTER_ID, undefined, key),
      kind: 'plugin',
      name: key,
      ...(description !== undefined ? { description } : {}),
      owner: ADAPTER_ID,
      pluginKey: key,
      ...(market !== undefined ? { marketplace: market } : {}),
      ...(asString(mkt?.['source_type']) !== undefined ? { marketplaceSource: { source: asString(mkt?.['source_type']) } } : {}),
      ...(version !== undefined ? { version } : {}),
      enabled: enabled ?? 'unknown',
      manifest: { location: manifestAbs !== undefined ? '.codex-plugin' : 'none', ...(manifestAbs !== undefined ? { path: toDisplay(manifestAbs, ctx) } : {}) },
      otherCachedVersions: versions.slice(0, -1),
      occurrences: [{ tool: ADAPTER_ID, scope, badge, path: { path: cfg.display, isSymlink: false }, evidence: [evidence] }],
      warningIds: [],
    };
    emitter.addNode(node);
    emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: node.id, confidence: 'confirmed', evidence: [evidence] });
    count += 1;
  }
  return count;
}

/** `~/.codex/AGENTS.md` → instruction(role 'agents-md'). 만들면 1, 없으면 0. */
export async function scanCodexAgentsMd(
  ctx: ScanContext, emitter: Emitter, agentsMdAbs: string, scope: ScopeKind, badge: OriginBadge,
): Promise<number> {
  const display = toDisplay(agentsMdAbs, ctx);
  const res = await readInstruction(ctx, agentsMdAbs, 'agents-md', { tool: ADAPTER_ID, scope, badge });
  if (!res.ok) {
    readFail(emitter, display, res.error.code, '지침 파일을 읽지 못했습니다');
    return 0;
  }
  emitter.addNode(res.value);
  emitter.addEdge({ kind: 'contains', from: TOOL_NODE_ID, to: res.value.id, confidence: 'confirmed', evidence: [{ file: display }] });
  return 1;
}
