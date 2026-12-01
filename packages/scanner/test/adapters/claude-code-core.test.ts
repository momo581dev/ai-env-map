/**
 * Claude Code 코어 어댑터(3단계) 테스트.
 *
 * - 픽스처(fixtures/claude-code)를 packages/scanner/.tmp/<랜덤>/home으로
 *   복사하고, `.claude.json`의 `__HOME__` 토큰을 실제 tmp 경로로 치환하며,
 *   symlink 픽스처(shared-one)는 실행 시 만든다.
 * - invokes 엣지 검증을 위해 미설치 stub opencode 어댑터를 함께 돌린다
 *   (tool:opencode 노드가 링커 사전에 존재해야 엣지가 유지된다).
 * - 실제 홈은 읽지 않는다.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  HookGroupNode,
  InstructionNode,
  McpServerNode,
  SkillNode,
  SubagentNode,
  ToolNode,
} from '@ai-env/schema';
import { runScan, stubAdapter } from '@ai-env/scanner';
import type { Adapter } from '../../src/adapter';
import type { ScanContext } from '../../src/context';
import { claudeCodeAdapter } from '../../src/adapters/claude-code';
import { scanCore } from '../../src/adapters/claude-code/core';
import { listProjectCandidates } from '../../src/projects';
import { createSafeFs } from '../../src/core/safe-fs';

// test/adapters/에서 저장소 루트까지 4단계 위다.
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));
const fixtureHome = join(repoRoot, 'fixtures', 'claude-code');
const tmpBase = join(repoRoot, 'packages', 'scanner', '.tmp');

const tmpRoots: string[] = [];

/** 픽스처를 tmp 홈으로 복사하고 토큰 치환·symlink 생성을 한다. 홈 경로를 돌려준다. */
async function makeHome(): Promise<string> {
  await mkdir(tmpBase, { recursive: true });
  const tmp = await mkdtemp(join(tmpBase, `claude-core-${randomUUID()}-`));
  tmpRoots.push(tmp);
  const home = join(tmp, 'home');
  await cp(fixtureHome, home, { recursive: true });
  // 절대경로를 커밋할 수 없으므로 .claude.json의 __HOME__ 토큰을 실제 tmp 경로로 치환한다.
  const claudeJson = join(home, '.claude.json');
  const text = await readFile(claudeJson, 'utf8');
  await writeFile(claudeJson, text.replaceAll('__HOME__', home), 'utf8');
  // symlink 픽스처는 커밋하지 않고 실행 시 만든다.
  await symlink('../../.agents/skills/shared-one', join(home, '.claude', 'skills', 'shared-one'));
  return home;
}

afterAll(async () => {
  for (const tmp of tmpRoots) await rm(tmp, { recursive: true, force: true });
});

function makeCtx(home: string): ScanContext {
  return {
    home,
    homeReal: realpathSync(home),
    fs: createSafeFs(),
    now: () => new Date('2026-01-01T00:00:00Z'),
  };
}

const ADAPTERS: Adapter[] = [claudeCodeAdapter, stubAdapter('opencode', 1, 'opencode')];

function toolNode(result: { nodes: readonly { id: string }[] }): ToolNode | undefined {
  return (result.nodes.find((n) => n.id === 'tool:claude-code') as ToolNode | undefined);
}

describe('claudeCodeAdapter.detect', () => {
  it('.claude 디렉터리·.claude.json이 있으면 installed이고 roots는 존재하는 것들', async () => {
    const home = await makeHome();
    const res = await claudeCodeAdapter.detect(makeCtx(home));
    expect(res).toEqual({ installed: true, roots: [join(home, '.claude'), join(home, '.claude.json')] });
  });

  it('둘 다 없으면 not-installed', async () => {
    await mkdir(tmpBase, { recursive: true });
    const tmp = await mkdtemp(join(tmpBase, `claude-core-${randomUUID()}-`));
    tmpRoots.push(tmp);
    const home = join(tmp, 'empty-home');
    await mkdir(home, { recursive: true });
    const res = await claudeCodeAdapter.detect(makeCtx(home));
    expect(res).toEqual({ installed: false });
  });
});

describe('claudeCodeAdapter 전역 스캔', () => {
  let home: string;
  let result: Awaited<ReturnType<typeof runScan>>;
  let fs: ReturnType<typeof createSafeFs>;

  beforeAll(async () => {
    home = await makeHome();
    fs = createSafeFs();
    result = await runScan({ home, adapters: ADAPTERS, fs });
  });

  it('ToolNode: 설치·루트·defaultModel·counts', () => {
    const tool = toolNode(result);
    expect(tool).toBeDefined();
    expect(tool?.status).toBe('installed');
    expect(tool?.tier).toBe(1);
    expect(tool?.name).toBe('Claude Code');
    expect(tool?.partial).toBe(false);
    expect(tool?.defaultModel).toBe('opus');
    expect(tool?.roots).toEqual(['~/.claude', '~/.claude.json']);
    // 8b 링커: counts는 tool에서 직접 나가는 contains 엣지로 재계산된다.
    // ~/.ai/AGENTS.md는 CLAUDE.md의 import(references)라 직접 contains가 없어 1개다.
    expect(tool?.counts).toEqual({ subagents: 2, skills: 2, mcp: 2, hooks: 4, instructions: 1 });
    expect(result.errors).toHaveLength(0);
  });

  it('HookGroup 4개: 관리 주체·이벤트명·matcher·handler', () => {
    const hooks = result.nodes.filter((n): n is HookGroupNode => n.kind === 'hook-group');
    expect(hooks.map((h) => h.id).sort()).toEqual([
      'hook:claude-code:global:-:PostToolBatch:0',
      'hook:claude-code:global:-:PostToolUse:0',
      'hook:claude-code:global:-:PreToolUse:0',
      'hook:claude-code:global:-:SessionStart:0',
    ]);
    const byEvent = new Map(hooks.map((h) => [h.event, h]));
    expect(byEvent.get('PreToolUse')?.managedBy).toBe('kmux');
    expect(byEvent.get('PreToolUse')?.name).toBe('PreToolUse · Bash');
    expect(byEvent.get('PreToolUse')?.matcher).toBe('Bash');
    expect(byEvent.get('PostToolUse')?.managedBy).toBe('usage-bar');
    expect(byEvent.get('PostToolUse')?.name).toBe('PostToolUse');
    // 알 수 없는 이벤트명도 문자열 그대로
    expect(byEvent.get('PostToolBatch')?.managedBy).toBe('orca');
    expect(byEvent.get('PostToolBatch')?.event).toBe('PostToolBatch');
    const session = byEvent.get('SessionStart');
    expect(session?.managedBy).toBe('user');
    expect(session?.handlerCount).toBe(2);
    expect(session?.handlerTypes).toEqual(['command', 'prompt']);
    // occurrence evidence: 파일·line·keyPath
    expect(session?.occurrences[0]?.evidence[0]?.file).toBe('~/.claude/settings.json');
    expect(typeof session?.occurrences[0]?.evidence[0]?.line).toBe('number');
    expect(session?.occurrences[0]?.evidence[0]?.keyPath).toBe('hooks.SessionStart[0]');
    // tool → hook contains
    for (const h of hooks) {
      expect(
        result.edges.some((e) => e.kind === 'contains' && e.from === 'tool:claude-code' && e.to === h.id),
      ).toBe(true);
    }
  });

  it('subagent: frontmatter 메타·invokes 엣지(중복 없이 1개)', () => {
    const coordinator = result.nodes.find((n) => n.id === 'agent:claude-code:global:-:coordinator') as
      SubagentNode | undefined;
    expect(coordinator).toBeDefined();
    expect(coordinator?.format).toBe('markdown');
    expect(coordinator?.model).toBe('opus');
    expect(coordinator?.effort).toBe('high');
    expect(coordinator?.frontmatterKeys).toEqual(['description', 'effort', 'model', 'name', 'tools']);
    expect(coordinator?.description).toBe('워커 에이전트를 조율하고 작업을 분배한다');
    expect(coordinator?.occurrences[0]?.path.path).toBe('~/.claude/agents/coordinator.md');

    const plain = result.nodes.find((n) => n.id === 'agent:claude-code:global:-:plain') as
      SubagentNode | undefined;
    expect(plain?.name).toBe('plain');
    expect(plain?.frontmatterKeys).toEqual([]);

    // --agent opencode와 opencode run은 같은 대상(tool:opencode)이라 한 번만.
    const invokes = result.edges.filter((e) => e.kind === 'invokes');
    expect(invokes).toHaveLength(1);
    expect(invokes[0]?.from).toBe('agent:claude-code:global:-:coordinator');
    expect(invokes[0]?.to).toBe('tool:opencode');
    expect(invokes[0]?.confidence).toBe('inferred');
    expect(invokes[0]?.evidence[0]?.file).toBe('~/.claude/agents/coordinator.md');
    // 줄 번호는 frontmatter를 포함한 파일 기준
    expect(invokes[0]?.evidence[0]?.line).toBe(13);
  });

  it('skills: local-skill·shared-one(symlink, linksTo), synced는 제외', () => {
    const skills = result.nodes.filter((n): n is SkillNode => n.kind === 'skill');
    expect(skills.map((s) => s.dirName).sort()).toEqual(['local-skill', 'shared-one']);

    const shared = skills.find((s) => s.dirName === 'shared-one');
    expect(shared?.realPath).toBe('~/.agents/skills/shared-one');
    expect(shared?.occurrences[0]?.path.isSymlink).toBe(true);
    expect(shared?.occurrences[0]?.path.linkTarget).toBe('../../.agents/skills/shared-one');
    expect(
      result.edges.some(
        (e) => e.kind === 'linksTo' && e.from === 'tool:claude-code' && e.to === shared?.id,
      ),
    ).toBe(true);
    expect(skills.some((s) => s.dirName === 'synced')).toBe(false);
  });

  it('지침: CLAUDE.md → AGENTS.md references, 본문은 저장 안 함', () => {
    const claudeMd = result.nodes.find((n) => n.id === 'instr:~/.claude/CLAUDE.md') as
      InstructionNode | undefined;
    expect(claudeMd).toBeDefined();
    expect(claudeMd?.role).toBe('claude-md');
    const agentsMd = result.nodes.find((n) => n.id === 'instr:~/.ai/AGENTS.md') as
      InstructionNode | undefined;
    expect(agentsMd).toBeDefined();
    expect(agentsMd?.role).toBe('agents-md');

    const refs = result.edges.filter((e) => e.kind === 'references');
    expect(refs).toHaveLength(1);
    expect(refs[0]?.from).toBe('instr:~/.claude/CLAUDE.md');
    expect(refs[0]?.to).toBe('instr:~/.ai/AGENTS.md');
    expect(refs[0]?.confidence).toBe('confirmed');
    expect(refs[0]?.evidence[0]?.file).toBe('~/.claude/CLAUDE.md');
  });

  it('MCP: 2개 선언, env/headers는 키 이름만', () => {
    const mcps = result.nodes.filter((n): n is McpServerNode => n.kind === 'mcp-server');
    expect(mcps.map((m) => m.name).sort()).toEqual(['http-one', 'stdio-one']);
    const stdio = mcps.find((m) => m.name === 'stdio-one') as McpServerNode;
    expect(stdio.transport).toBe('stdio');
    expect(stdio.envKeys).toEqual(['API_KEY']);
    expect(stdio.headerKeys).toEqual([]);
    expect(stdio.occurrences[0]?.evidence[0]?.keyPath).toBe('mcpServers.stdio-one');
    const http = mcps.find((m) => m.name === 'http-one') as McpServerNode;
    expect(http.transport).toBe('http');
    expect(http.headerKeys).toEqual(['Authorization']);
    for (const m of mcps) {
      expect(
        result.edges.some((e) => e.kind === 'contains' && e.from === 'tool:claude-code' && e.to === m.id),
      ).toBe(true);
    }
  });

  it('비밀값·홈 절대경로가 결과 어디에도 없다', () => {
    const json = JSON.stringify(result);
    expect(json).not.toContain('SECRET_SENTINEL');
    expect(json).not.toContain('user@example.invalid');
    expect(json).not.toContain('dummy');
    // hook 명령 원문 조각
    expect(json).not.toContain('KMUX_MANAGED');
    expect(json).not.toContain('USAGE_BAR_MANAGED');
    expect(json).not.toContain('ORCA_AGENT_HOOK');
    expect(json).not.toContain('agent-hooks');
    expect(json).not.toContain(home);
    // 화이트리스트 밖 설정 파일은 열지 않는다
    expect(fs.accessLog.some((p) => p.endsWith('settings-alt.json'))).toBe(false);
    expect(fs.accessLog.some((p) => p.endsWith('settings.json.bak'))).toBe(false);
    expect(fs.accessLog.some((p) => p.endsWith('.claude/settings.json'))).toBe(true);
  });
});

describe('scanCore 직접 호출 (링커 이전 출력)', () => {
  it('orca hook 그룹은 hookedBy confirmed 엣지를 낸다(evidence에 keyPath·line)', async () => {
    const home = await makeHome();
    const out = await scanCore(makeCtx(home), { kind: 'global' });
    // 참고: 러너 결과를 쓰지 않는 이유는 orch:orca 노드가 7단계(Orca 어댑터)에서
    // 만들어지기 전까지 링커의 from/to 존재 검사에서 이 엣지가 제거되기 때문이다.
    const orcaHook = out.nodes.find(
      (n): n is HookGroupNode => n.kind === 'hook-group' && n.event === 'PostToolBatch',
    );
    expect(orcaHook?.managedBy).toBe('orca');
    const edge = out.edges.find((e) => e.kind === 'hookedBy' && e.from === orcaHook?.id);
    expect(edge?.to).toBe('orch:orca');
    expect(edge?.confidence).toBe('confirmed');
    expect(edge?.evidence).toEqual([
      {
        file: '~/.claude/settings.json',
        keyPath: 'hooks.PostToolBatch[0]',
        line: expect.any(Number),
      },
    ]);
  });
});

describe('claudeCodeAdapter 프로젝트 스캔', () => {
  it('badge·enabled·project-local을 구분하고 ToolNode는 전역 값을 유지한다', async () => {
    const home = await makeHome();
    const project = join(home, 'projects', 'demo');
    const result = await runScan({ home, project, adapters: ADAPTERS });

    expect(result.scope).toEqual({ kind: 'project', path: '~/projects/demo' });

    // 전역 4개 + 프로젝트-local 1개
    const hooks = result.nodes.filter((n): n is HookGroupNode => n.kind === 'hook-group');
    expect(hooks.length).toBeGreaterThanOrEqual(5);
    const localHook = hooks.find((h) => h.event === 'UserPromptSubmit');
    expect(localHook?.managedBy).toBe('user');
    // settings.local.json hook은 via 'local'로 id가 겹치지 않는다(리뷰 H3).
    expect(localHook?.id).toBe('hook:claude-code:project:local:UserPromptSubmit:0');
    expect(localHook?.occurrences[0]?.badge).toBe('project-local');

    // .mcp.json 서버: 링커 병합 후 선언(mcpdecl:*) 노드는 지문(mcp:fp:*) 노드로 합쳐진다.
    // enabled·badge 기대값은 유지한다. 이 픽스처의 세 서버는 지문이 모두 고유해(단일 occurrence)
    // 병합 enabled 규칙(하나라도 true면 true)과 어긋나는 단언이 없다.
    const mergedMcp = (name: string): McpServerNode | undefined =>
      result.nodes.find(
        (n): n is McpServerNode =>
          n.kind === 'mcp-server' && n.id.startsWith('mcp:fp:') && (n.name === name || n.aliases.includes(name)),
      );
    const projMcp = mergedMcp('proj-mcp');
    expect(projMcp).toBeDefined();
    expect(projMcp?.enabled).toBe(true);
    expect(projMcp?.occurrences[0]?.badge).toBe('project');
    expect(projMcp?.occurrences[0]?.evidence[0]?.keyPath).toBe('mcpServers.proj-mcp');
    expect(typeof projMcp?.occurrences[0]?.evidence[0]?.line).toBe('number');
    const otherMcp = mergedMcp('other-mcp');
    expect(otherMcp?.enabled).toBeUndefined();

    // ~/.claude.json projects 항목의 mcpServers: badge project-local
    const localOnly = mergedMcp('local-only');
    expect(localOnly).toBeDefined();
    expect(localOnly?.occurrences[0]?.badge).toBe('project-local');
    expect(localOnly?.occurrences[0]?.evidence[0]?.keyPath).toBe(
      'projects["~/projects/demo"].mcpServers.local-only',
    );

    // 프로젝트 skill·지침
    const projSkill = result.nodes.find(
      (n) => n.id === 'skill:~/projects/demo/.claude/skills/proj-skill',
    ) as SkillNode | undefined;
    expect(projSkill).toBeDefined();
    expect(projSkill?.occurrences[0]?.badge).toBe('project');
    const projMd = result.nodes.find((n) => n.id === 'instr:~/projects/demo/CLAUDE.md') as
      InstructionNode | undefined;
    expect(projMd).toBeDefined();
    expect(projMd?.occurrences[0]?.badge).toBe('project');

    // ToolNode는 전역에서 만든 것 하나(프로젝트에서 새로 만들지 않음).
    const tools = result.nodes.filter((n) => n.id === 'tool:claude-code');
    expect(tools).toHaveLength(1);
    // counts는 8b 링커가 병합 그래프의 contains 엣지로 재계산하므로
    // 전역+프로젝트 합산 값이다(전역 2/2/2/4/2 + 프로젝트 1/1/3/1).
    expect((tools[0] as ToolNode).counts).toEqual({
      subagents: 2,
      skills: 3,
      mcp: 5,
      hooks: 5,
      instructions: 2,
    });

    const json = JSON.stringify(result);
    expect(json).not.toContain('SECRET_SENTINEL');
    expect(json).not.toContain(home);
  });
});

describe('listProjectCandidates', () => {
  it('~/.claude.json의 projects 키(정렬)와 존재 여부를 돌려준다', async () => {
    const home = await makeHome();
    const candidates = await listProjectCandidates({ home });
    expect(candidates).toEqual([
      { path: '~/projects/demo', exists: true, sources: ['claude-json'] },
      { path: '~/projects/gone', exists: false, sources: ['claude-json'] },
    ]);
  });

  it('.claude.json이 없으면 빈 목록', async () => {
    await mkdir(tmpBase, { recursive: true });
    const tmp = await mkdtemp(join(tmpBase, `claude-core-${randomUUID()}-`));
    tmpRoots.push(tmp);
    const home = join(tmp, 'home');
    await mkdir(home, { recursive: true });
    expect(await listProjectCandidates({ home })).toEqual([]);
  });
});

describe('파싱 실패 격리', () => {
  it('settings.json이 깨지면 PARSE 오류·parse-error 경고, 나머지 항목은 계속 수집', async () => {
    const home = await makeHome();
    await writeFile(join(home, '.claude', 'settings.json'), '{{{', 'utf8');
    const result = await runScan({ home, adapters: ADAPTERS });

    const parseErr = result.errors.find(
      (e) => e.adapter === 'claude-code' && e.code === 'PARSE' && e.path === '~/.claude/settings.json',
    );
    expect(parseErr).toBeDefined();
    expect(typeof parseErr?.line).toBe('number');
    expect(
      result.warnings.some(
        (w) => w.kind === 'parse-error' && w.evidence.some((e) => e.file === '~/.claude/settings.json'),
      ),
    ).toBe(true);

    // settings와 무관한 항목은 계속 수집된다.
    expect(result.nodes.some((n) => n.id === 'agent:claude-code:global:-:coordinator')).toBe(true);
    expect(result.nodes.some((n) => n.id === 'skill:~/.claude/skills/local-skill')).toBe(true);
    expect(result.nodes.some((n) => n.id === 'instr:~/.claude/CLAUDE.md')).toBe(true);
    const tool = toolNode(result);
    expect(tool?.partial).toBe(true);
    expect(tool?.defaultModel).toBeUndefined();
  });
});
