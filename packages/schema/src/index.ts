/**
 * @ai-env/schema — 스캐너와 뷰어가 공유하는 정규화 모델 타입(design.md 4절).
 *
 * - 런타임 의존성이 없어야 한다.
 * - 빌드 없이 TS 소스를 `exports`로 직접 소비한다.
 * - 비밀값·본문 원문을 담는 필드는 의도적으로 존재하지 않는다(design.md 6절).
 */

/** 스캔 결과의 스키마 버전. */
export const SCHEMA_VERSION = 1 as const;

/**
 * 사용자에게 표시하는 경로. 홈 디렉터리 하위면 `~/...`로 치환된 값이다.
 *
 * 결정적 ID 규칙(design.md 4절)에서 경로가 들어가는 ID(`store:<realPath>`,
 * `skill:<realPath>`, `instr:<realPath>`)는 이 DisplayPath 값을 쓴다.
 * 이유: 출력·저장 어디에도 홈 절대경로(/Users/<이름> 등)가 남지 않게 하기 위해서다.
 * 같은 파일은 항상 같은 DisplayPath로 치환되므로 ID 안정성이 유지된다.
 */
export type DisplayPath = string;

/**
 * 도구 식별자. Tier 3 자동 탐색 도구는 `tier3:<디렉터리 이름>` 형태를 쓴다.
 * `shared`는 공유 저장소 스캐너 귀속용 — ToolNode는 만들지 않는다.
 */
export type ToolId =
  | 'claude-code'
  | 'opencode'
  | 'codex'
  | 'orca'
  | 'cursor'
  | 'gemini'
  | 'antigravity'
  | 'vscode'
  | 'claude-desktop'
  | 'shared'
  | `tier3:${string}`;

/** 지원 등급(design.md 3절). 1=전체 어댑터, 2=MCP·지침만, 3=skill 개수만. */
export type Tier = 1 | 2 | 3;

/** 관계 신뢰도. Orca 흔적 추론 등에서 확정/가능/추정을 구분한다(design.md 5절). */
export type Confidence = 'confirmed' | 'possible' | 'inferred';

/** 스캔 범위. */
export type ScopeKind = 'global' | 'project';

/** 출처 배지: 전역 / 프로젝트 / 프로젝트 전용(local) / 플러그인 / 공유 저장소. */
export type OriginBadge = 'global' | 'project' | 'project-local' | 'plugin' | 'shared';

/** 근거. 파일·줄·키 경로 수준만 남기고 내용 원문은 저장하지 않는다. */
export interface Evidence {
  /** 근거 파일(DisplayPath). */
  file: DisplayPath;
  line?: number;
  /** 설정 파일 안의 키 경로(예: `mcpServers.context7.command`). */
  keyPath?: string;
  /** 추가 설명. 비밀값과 오류 원문을 포함하지 않는다. */
  note?: string;
}

/** 경로 참조. symlink 실체와 상태를 함께 표현한다. */
export interface PathRef {
  path: DisplayPath;
  /** symlink를 realpath로 푼 값. 자기 자신이면 path와 같다. */
  realPath?: DisplayPath;
  isSymlink: boolean;
  linkTarget?: DisplayPath;
  /** 끊어진 symlink(대상이 없음). */
  broken?: boolean;
  /** symlink 루프(ELOOP). */
  loop?: boolean;
}

/** 한 노드가 어느 도구·범위에서 발견됐는지. 같은 실체를 여러 도구가 쓰면 여러 개다. */
export interface Occurrence {
  tool: ToolId;
  scope: ScopeKind;
  badge: OriginBadge;
  /** 경유지 식별자(프로젝트 경로, 플러그인 키 등). */
  via?: string;
  path: PathRef;
  evidence: Evidence[];
}

/** 노드 종류 상수. `NodeKind` 유니온 타입은 이 배열에서 파생한다. */
export const NODE_KINDS = [
  'tool',
  'orchestrator',
  'shared-store',
  'subagent',
  'skill',
  'mcp-server',
  'plugin',
  'hook-group',
  'instruction',
  'model-provider',
] as const;

/** 노드 종류(design.md 4절). */
export type NodeKind = (typeof NODE_KINDS)[number];

/** 모든 노드의 공통 필드. 각 노드 타입이 `NodeBase<'종류'>`를 확장한다. */
export interface NodeBase<K extends NodeKind = NodeKind> {
  /** 결정적 ID(design.md 4절). 드래그 위치 저장 키이므로 안정적이어야 한다. */
  id: string;
  kind: K;
  name: string;
  description?: string;
  occurrences: Occurrence[];
  /** 이 노드에 붙은 Warning.id 목록. */
  warningIds: string[];
}

/** 도구 설치 상태. */
export type ToolStatus = 'installed' | 'not-installed' | 'error';

/** 카드의 섹션(개수 배지 단위). */
export type SectionKind =
  | 'subagents'
  | 'skills'
  | 'mcp'
  | 'plugins'
  | 'hooks'
  | 'instructions'
  | 'models';

/**
 * Tier 3 도구의 skill 링크 프로파일.
 * skill 설치 도구가 일괄 생성한 "공유 저장소 symlink만 있는 도구"를
 * 판별·묶는 근거다(readDir·lstat·resolveLink만 쓰고 파일을 열지 않는다).
 */
export interface Tier3Profile {
  /** 도구 루트 1단계 항목이 `skills` 하나뿐인지(.DS_Store는 무시). */
  onlySkillsDir: boolean;
  /** skills/ 항목이 공유 저장소(`~/.agents/skills`·`~/.ai/skills`) 아래 symlink인지. */
  linkedToShared: 'all' | 'some' | 'none';
  /** linkedToShared가 'all'일 때 대상 공유 저장소 노드 ID(`store:` 규칙). */
  sharedStoreId?: string;
}

/** Tier 1·2 도구 카드. */
export interface ToolNode extends NodeBase<'tool'> {
  toolId: ToolId;
  tier: Tier;
  status: ToolStatus;
  /** 일부 섹션만 읽었거나 오류로 일부가 누락됐으면 true. */
  partial: boolean;
  /** 스캔한 설정 루트 디렉터리들. */
  roots: DisplayPath[];
  defaultModel?: string;
  smallModel?: string;
  /** 기능 플래그. 값은 존재 여부만 저장한다. */
  features?: Record<string, boolean>;
  counts: Partial<Record<SectionKind, number>>;
  /** Tier 3 도구의 skill 링크 프로파일(Tier 1·2는 항상 없다). */
  tier3Profile?: Tier3Profile;
  errors: ScanError[];
}

/** 오케스트레이터 카드. v1은 Orca만 있고, 설정 파일이 없어 흔적으로 추론한다. */
export interface OrchestratorNode extends NodeBase<'orchestrator'> {
  orchestratorId: 'orca';
  /** 흔적으로 발견한 hook 스크립트. target은 연결 대상 도구 ID 등. */
  hookScripts: { target: string; path: PathRef }[];
}

/** 공유 저장소 카드(`~/.agents/skills`, `~/.ai/` 등). */
export interface SharedStoreNode extends NodeBase<'shared-store'> {
  storeKind: 'skills' | 'instructions';
  root: PathRef;
  /** 출처 lockfile(예: `~/.agents/skills/.skill-lock.json`). */
  lockfile?: PathRef;
}

/** 서브에이전트 블록. 본문은 저장하지 않고 frontmatter 키 이름만 남긴다. */
export interface SubagentNode extends NodeBase<'subagent'> {
  owner: ToolId;
  format: 'markdown' | 'toml';
  model?: string;
  effort?: string;
  sandboxMode?: string;
  category?: string;
  /** frontmatter에서 읽은 키 이름만(값은 저장하지 않는다). */
  frontmatterKeys: string[];
}

/** skill 블록. `realpath`로 중복을 제거하고 ID 기준도 realpath다. */
export interface SkillNode extends NodeBase<'skill'> {
  /** realpath(DisplayPath, `~/...`). 중복 제거와 `skill:` ID의 기준. */
  realPath: DisplayPath;
  dirName: string;
  frontmatterName?: string;
  /** 숨김 skill(예: Codex `.system/`). */
  hidden: boolean;
  lock?: {
    source?: string;
    sourceType?: string;
    sourceUrl?: string;
    updatedAt?: string;
  };
}

/** MCP 전송 방식. */
export type McpTransport = 'stdio' | 'http' | 'sse' | 'unknown';

/** MCP 서버 블록. 동일성은 이름이 아니라 fingerprint(실행 지문)로 판정한다. */
export interface McpServerNode extends NodeBase<'mcp-server'> {
  transport: McpTransport;
  /**
   * 실행 지문. 정제 전 값으로 계산한 sha256 앞 16자(design.md 5절).
   * local=command+args 정규화, remote=url.
   */
  fingerprint: string;
  command?: string;
  /** 표시용으로 정제된 args. 민감값은 `<redacted>`로 가린다. */
  args?: string[];
  /** userinfo를 제거하고 query 값을 `<redacted>`로 가린 URL. */
  url?: string;
  /** 키 이름만 저장한다(비밀값은 스캔 단계에서 버린다). */
  envKeys: string[];
  headerKeys: string[];
  enabled?: boolean;
  /** 같은 지문을 가리키는 다른 이름들. */
  aliases: string[];
}

/** 플러그인 실행 위치. 서버 프로세스 자동 로드='server', TUI 전용='tui'. */
export type PluginKind = 'server' | 'tui';

/** 플러그인 블록. */
export interface PluginNode extends NodeBase<'plugin'> {
  owner: ToolId;
  pluginKey: string;
  marketplace?: string;
  marketplaceSource?: { source?: string; repo?: string };
  version?: string;
  /** 플러그인 실행 위치. opencode 플러그인에서 서버/TUI를 구분한다. */
  pluginKind?: PluginKind;
  installScope?: 'user' | 'project' | 'local';
  /** 활성 여부. 어느 설정에도 없으면 'unknown'(미지정). */
  enabled: boolean | 'unknown';
  installPath?: PathRef;
  manifest: {
    location: '.claude-plugin' | 'root' | '.codex-plugin' | 'none';
    path?: DisplayPath;
  };
  /** 캐시에 남은 이전 버전들(UI에서는 개수만 표시). */
  otherCachedVersions: string[];
  commandCount?: number;
}

/** hook 관리 주체. 마커(`KMUX_MANAGED_*` 등)로 판별하고, 없으면 'user'. */
export type HookManager = 'kmux' | 'usage-bar' | 'orca' | 'user' | 'plugin';

/** hook 그룹 블록. 명령 원문 필드는 의도적으로 없다(design.md 5절). */
export interface HookGroupNode extends NodeBase<'hook-group'> {
  owner: ToolId;
  /** 이벤트 이름. 도구마다 종류가 다르므로 enum으로 묶지 않는다. */
  event: string;
  matcher?: string;
  managedBy: HookManager;
  handlerCount: number;
  handlerTypes: string[];
}

/** 지침 블록. 본문은 저장하지 않고 메타데이터와 import 목록만 남긴다. */
export interface InstructionNode extends NodeBase<'instruction'> {
  role: 'claude-md' | 'agents-md' | 'gemini-md' | 'other';
  /** realpath(DisplayPath, `~/...`). `instr:` ID의 기준. */
  realPath: DisplayPath;
  bytes: number;
  sha256: string;
  /** 줄바꿈·공백·연속 빈 줄을 정규화한 뒤 계산한 해시(design.md 5절). */
  normalizedSha256: string;
  imports: {
    /** 원문 import 지시자 한 줄(본문은 저장하지 않는다). */
    raw: string;
    resolved?: DisplayPath;
    missing?: boolean;
  }[];
}

/** 모델 프로바이더 블록. */
export interface ModelProviderNode extends NodeBase<'model-provider'> {
  owner: ToolId;
  providerId: string;
  npm?: string;
  optionKeys: string[];
  modelIds: string[];
}

/** 모든 노드 타입의 유니온. */
export type AnyNode =
  | ToolNode
  | OrchestratorNode
  | SharedStoreNode
  | SubagentNode
  | SkillNode
  | McpServerNode
  | PluginNode
  | HookGroupNode
  | InstructionNode
  | ModelProviderNode;

/** 관계 종류 상수. `EdgeKind` 유니온 타입은 이 배열에서 파생한다. */
export const EDGE_KINDS = [
  'contains',
  'providedBy',
  'linksTo',
  'references',
  'copiedFrom',
  'hookedBy',
  'invokes',
  'readsFrom',
] as const;

/**
 * 관계 종류(design.md 4절). 방향 규약:
 * - `contains`: Tool|SharedStore|Plugin|Subagent → 항목
 * - `providedBy`: 항목 → Plugin
 * - `linksTo`: Tool → Skill/Instruction/SharedStore (symlink 공유)
 * - `readsFrom`: Tool → SharedStore|Tool (도구가 기본 탐색 경로로 직접 읽는 skill 디렉터리의 소유 카드. detail.searchPath = 탐색 경로 DisplayPath)
 * - `references`: Instruction → Instruction 또는 Tool → Instruction
 * - `copiedFrom`: 복사본 → 원본
 * - `hookedBy`: Tool|HookGroup → Orchestrator
 * - `invokes`: Subagent → Tool|Subagent
 */
export type EdgeKind = (typeof EDGE_KINDS)[number];

/** 카드 간 관계. `contains`·`providedBy`는 카드 안 구조로만 표현한다. */
export interface Edge {
  /** `edgeId()`로 만든 결정적 ID. */
  id: string;
  kind: EdgeKind;
  from: string;
  to: string;
  confidence: Confidence;
  evidence: Evidence[];
  label?: string;
  detail?: Record<string, string | number | boolean>;
}

/** 경고 종류 상수. `WarningKind` 유니온 타입은 이 배열에서 파생한다. */
export const WARNING_KINDS = [
  'broken-symlink',
  'mcp-name-conflict',
  'instruction-copy-mismatch',
  'skill-duplicate',
  'parse-error',
] as const;

/** 경고 5종(design.md 7절). */
export type WarningKind = (typeof WARNING_KINDS)[number];

/** 경고. 상단 요약 배지로 표시하고 클릭하면 해당 위치로 이동한다. */
export interface Warning {
  id: string;
  kind: WarningKind;
  severity: 'warning' | 'error';
  /** 한국어 메시지. 비밀값과 오류 원문을 포함하지 않는다. */
  message: string;
  nodeIds: string[];
  evidence: Evidence[];
}

/** 스캔 오류 코드. 파서 오류는 반드시 `PARSE`다. */
export type ErrorCode =
  | 'ENOENT'
  | 'EACCES'
  | 'ELOOP'
  | 'TOO_LARGE'
  | 'DENIED'
  | 'TIMEOUT'
  | 'PARSE'
  | 'UNKNOWN';

/**
 * 어댑터별 오류. 파서 오류라면 `{code:'PARSE', line?, column?}`만 남기고
 * 원 메시지는 버린다(design.md 6절).
 */
export interface ScanError {
  adapter: ToolId;
  path?: DisplayPath;
  /** 사람이 읽는 짧은 이유. 파서 원문 메시지는 넣지 않는다. */
  reason: string;
  code: ErrorCode;
  line?: number;
  column?: number;
}

/** 스캔 범위 정보. */
export type ScanScopeInfo = { kind: 'global' } | { kind: 'project'; path: DisplayPath };

/** 스캔 결과 최상위 구조. `npm run scan` 출력과 viewer로 전달되는 단위다. */
export interface ScanResult {
  schemaVersion: typeof SCHEMA_VERSION;
  /** ISO 8601 타임스탬프. */
  generatedAt: string;
  scanner: { version: string };
  /** 실행 플랫폼. v1은 macOS가 공식 지원이다. */
  platform: string;
  scope: ScanScopeInfo;
  nodes: AnyNode[];
  edges: Edge[];
  warnings: Warning[];
  errors: ScanError[];
  stats: {
    tools: { installed: number; notInstalled: number; error: number };
    nodes: number;
    edges: number;
    warnings: number;
  };
}

/** 프로젝트 선택 목록의 후보. 경로만 읽고 다른 키는 읽지 않는다. */
export interface ProjectCandidate {
  path: DisplayPath;
  exists: boolean;
  sources: ('claude-json' | 'codex-trust')[];
  trustLevel?: string;
}

/** `x`가 `NodeKind`인지 좁히는 런타임 가드. */
export function isNodeKind(x: unknown): x is NodeKind {
  return typeof x === 'string' && (NODE_KINDS as readonly string[]).includes(x);
}

/**
 * 관계의 결정적 ID. `` `${kind}:${from}->${to}` `` 형태다.
 * 같은 입력이면 항상 같은 값을 반환한다.
 * (노드 ID는 `:`, `~`만 쓰고 `->`를 포함하지 않으므로 구분이 유지된다.)
 */
export function edgeId(kind: EdgeKind, from: string, to: string): string {
  return `${kind}:${from}->${to}`;
}
