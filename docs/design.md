# ai-env-map 설계 문서

이 문서는 설계의 단일 기준(single source of truth)이다. 이후 세션과 구현 worker는 이 문서를 먼저 읽는다. 각 결정 뒤의 "이유"는 설계 확정 시점에 기록된 근거만 적었다. 이유가 적혀 있지 않은 항목은 근거가 따로 기록되지 않은 것이다.

## 1. 목적과 성격

### 목적
사용자의 로컬에 설치된 AI 도구(에이전트)의 구성 — skill, subagent, MCP, plugin, hook, 지침, 모델 — 과 도구 간 관계(오케스트레이터 → worker, 공유 skill/MCP/지침)를 카드·블록 보드로 시각화하는 대시보드.

### 성격
- 동료도 clone해 자기 환경에서 쓰는 범용 로컬 도구다. 1차 검증은 개발자 본인의 Mac이다.
- v1은 macOS만 공식 지원한다. Linux 경로는 2차다.
- 여러 사람의 환경을 수집하는 기능은 범위 밖이다. 이유: 외부 전송 금지 원칙.
- 완전 읽기 전용이다. 설정을 쓰는 기능은 넣지 않는다. 이유: 쓰기 기능은 설정 형식 파손 위험과 백업 범위 증가를 부른다.
- 갱신은 수동 새로고침이다(watch 없음). 이유: 감시 경로가 흩어져 있고 큰 캐시 디렉터리가 있어 watch는 비용 대비 이득이 적다.

## 2. 구조

TypeScript npm workspaces 모노레포. Node `>=22.12`.

| 패키지 | 역할 |
|---|---|
| `@ai-env/schema` (`packages/schema`) | 정규화 모델 타입. scanner와 viewer가 공유한다. 이유: 서로의 구현에 의존하지 않게 하기 위해. |
| `@ai-env/scanner` (`packages/scanner`) | 도구별 `Adapter`. 홈 경로를 인자로 받는다(테스트용). |
| `@ai-env/viewer` (`packages/viewer`) | Vite + React + React Flow(`@xyflow/react`), 자동 배치는 elkjs. |

패키지는 빌드 없이 TS 소스를 `exports`로 직접 소비한다.

### 의존성 (확정)
- typescript `~5.9.3`. 이유: 7.x는 메이저 전환판이라 보류.
- @xyflow/react `~12.12.1`. 이유: 13은 출시 직후라 보류.
- vite 8, vitest 5, react 19.3.
- elkjs(자동 배치), tsx(CLI 실행).
- jsonc-parser(JSONC), smol-toml(TOML), yaml(frontmatter 파싱).
- frontmatter는 gray-matter를 쓰지 않는다. `---` 구분자 분리는 직접 구현한다.
- 쓰지 않는다: glob 라이브러리, chokidar, express, `open` npm 패키지.

### 구현 단계 (10단계)
1 골격 + schema → 2 scanner 코어 → {3 Claude 코어, 4 Claude 플러그인, 5 opencode, 6 Codex, 7 Tier 2·3·공유·Orca, 9 뷰어 기본} 병렬 → 8 링커·경고·통합 픽스처 → 10 뷰어 상호작용.
각 단계에서 의미 있는 지점마다 커밋한다.

### Adapter 계약
- `detect()`: 설치 여부를 돌려준다.
- `scan(scope)`: 정규화 결과를 돌려준다.
- 미설치는 "미설치"로, 파싱 실패는 "오류(경로·이유)"로 표시하고 다른 어댑터는 계속 진행한다.

### viewer와 scanner 연결
dev 서버는 Vite 미들웨어 또는 작은 엔드포인트로 scanner를 호출한다. 새로고침이 곧 재스캔이다.

### 진입점
- `npm run dev`: viewer dev 서버(`127.0.0.1`).
- `npm run scan -- --project <path> --out output/scan.json`: 기본 출력은 stdout이다. `--out`을 주면 파일로 쓴다.
- 정적 HTML 내보내기(`npm run export`)는 2차 범위다.
- npm 패키지 배포는 하지 않는다. clone 후 실행한다.

### 테스트
- Vitest를 쓴다.
- `fixtures/<tool>/`에 가짜 홈 디렉터리를 두고, 픽스처에는 가짜 키 이름만 넣는다. 테스트는 실제 홈을 읽지 않는다.
- 비밀값 테스트: 비밀값 픽스처는 `SECRET_SENTINEL_` 접두 문자열과 `API_KEY="dummy"`를 쓴다. 두 센티널이 출력 전체에 없어야 통과한다.

## 3. 지원 범위

### Tier 1 (전체 어댑터)
- **Claude Code**: `~/.claude/`의 settings.json, agents, skills, plugins(규칙은 5절). `~/.claude.json`의 mcpServers와 projects.*.mcpServers.
- **opencode**: `~/.config/opencode/opencode.jsonc`. JSONC 파서(jsonc-parser)가 필요하다. mcp, instructions, provider, skills 링크, plugins를 읽는다. 기본 탐색 경로: `~/.agents/skills`(공유 저장소), `~/.claude/skills`(Claude Code 카드). 아래 "기본 탐색 경로" 참고.
- **Codex CLI**: `~/.codex/config.toml`(TOML)의 mcp_servers, plugins, features. `agents/**/*.toml`(카테고리 폴더), `skills/`와 숨김 `.system/`, AGENTS.md. `~/.codex/hooks.json`은 hook 규칙(5절)을 그대로 적용해 포함한다. 기본 탐색 경로: `~/.agents/skills`(공유 저장소). 아래 "기본 탐색 경로" 참고.

### 기본 탐색 경로
도구가 설정과 무관하게 기본 동작으로 직접 읽는 skill 디렉터리다. symlink가 없어도 생기므로 `linksTo`가 아니라 `readsFrom` 관계로 그린다. 레지스트리는 `packages/scanner/src/core/native-skill-roots.ts`다.

| 도구 | 경로 | 대상 카드 | 등급 | 근거 |
|---|---|---|---|---|
| opencode | `~/.agents/skills` | 공유 저장소 (`store:`) | 확정 | opencode Agent Skills 문서(확인 시점 2026-12) |
| opencode | `~/.claude/skills` | Claude Code (`tool:claude-code`) | 가능 | opencode Agent Skills 문서(확인 시점 2026-12). `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS`로 끌 수 있음 |
| Codex CLI | `~/.agents/skills` | 공유 저장소 (`store:`) | 확정 | Codex Agent Skills 문서, USER scope(확인 시점 2026-12) |

- 생성 조건: 출발 도구가 installed이고 경로가 존재할 때 만든다. 대상이 공유 저장소면 `~/.agents/skills` 저장소 노드가 있어야 한다(디렉터리가 있을 때만 만들어진다). 대상이 도구면 그 도구가 installed이고 경로가 디렉터리(symlink면 실체)여야 한다.
- 프로젝트 레벨 경로는 지원하지 않는다. 후속 확인은 8절에 남긴다.
- 등급 기준: 문서상 끌 방법이 없으면 확정, 환경변수 등으로 끌 수 있으면 가능이다.
- 결정 이유: `linksTo`는 symlink 공유를 뜻하므로 별도 종류로 분리했다. `readsFrom`은 개수 라벨에서 빼기 쉽다.

### 오케스트레이터: Orca
설정 파일이 없어 흔적으로 추론한다.
- `~/.orca/agent-hooks/*-hook.sh`
- opencode의 `plugins/orca-*`
- 에이전트 정의 본문의 호출문

Orca 앱 데이터(IndexedDB)는 읽지 않는다.

### Tier 2 (MCP·지침만)
- Cursor: `~/.cursor/mcp.json`
- Gemini/Antigravity: `~/.gemini/GEMINI.md`, `~/.gemini/settings.json`의 `mcpServers`(MCP 규칙 적용), `~/.gemini/antigravity/mcp_config.json`
- VS Code: User/mcp.json. 최상위 키는 `servers`다(세부 형식은 구현 중 확인). 빈 파일은 "설정 없음"으로 표시하며 오류가 아니다.
- Claude Desktop: claude_desktop_config.json
- 원격 주소: Gemini·Cursor 등 `mcpServers` 항목은 `url` → `httpUrl` → `serverUrl` 순으로 읽는다.

### Tier 3
- 홈 1단계 dot 디렉터리 중 `skills/`가 있는 것을 자동 탐색한다. 이유: 범용 도구에 맞음. Tier 1·2 도구 루트(`~/.claude`, `~/.codex`, `~/.cursor`, `~/.gemini`)와 공유 저장소 루트(`~/.agents`, `~/.ai`)는 제외한다.
- 개별 skill 노드는 만들지 않고 개수만 센다.
- 결과는 "감지됨 · skill N개"로 접힌 목록에 표시한다.
- 공유 링크 프로파일(`tier3Profile`, 도구 노드의 선택 필드). readDir·lstat·resolveLink만 쓰고 파일은 열지 않는다. `.DS_Store`는 무시한다.
  - `onlySkillsDir`: 루트 1단계 항목이 `skills` 하나뿐인지. 항목 이름만 본다.
  - `linkedToShared`: `skills/` 항목 중 공유 저장소(`~/.agents/skills`·`~/.ai/skills`의 realpath) 아래를 가리키는 symlink 비율. `all`(전부) / `some`(일부) / `none`(없음, 빈 `skills/` 포함). 끊어진·루프 symlink는 링크로 인정하지 않는다.
  - `sharedStoreId`: `all`일 때만 채운다(`store:` 규칙 ID). 여러 저장소에 걸리면 ID 사전순 첫 값을 쓴다.
- `all`이든 `some`이든 도구 → 공유 저장소 `linksTo` 엣지를 만든다. 저장소당 하나, 확정(confirmed), 근거는 링크된 항목 경로다.
- 이유: skill 설치 도구는 여러 에이전트 폴더에 공유 저장소 symlink만 일괄로 만드는 경우가 많다. 이런 도구가 개별 카드로 보드를 채우는 문제를 줄이려고 프로파일을 남기고, viewer가 묶는다(7절 "묶음 카드").

### 공유 저장소 카드
- `~/.agents/skills`: `.skill-lock.json`에 출처가 있다.
- `~/.ai/`: 공용 AGENTS.md.
- `~/.ai/skills`: 존재하면 공유 저장소로 취급한다. 없으면 표시하지 않는다.

### 범위(scope)
기본은 전역이다. 프로젝트 경로를 지정하면 전역과 프로젝트를 겹쳐 보여주고, 출처 배지를 붙인다: 전역 / 프로젝트 / 플러그인 / 공유 저장소 / 외부 경로.
전역 보기에서는 다른 프로젝트 전용(local scope) 플러그인을 숨긴다.

## 4. 정규화 모델

### 노드
`Tool`, `Orchestrator`, `SharedStore`, `Subagent`, `Skill`, `McpServer`, `Plugin`, `HookGroup`, `Instruction`, `ModelProvider`

### 노드 ID 규칙
- Tool: `tool:<toolId>`
- Orchestrator: `orch:orca`
- SharedStore: `store:<realPath>`
- Skill: `skill:<realPath>`
- Instruction: `instr:<realPath>`
- McpServer: 선언 단계에서는 `mcpdecl:<tool>:<scope>:<via|->:<name>`로 만들고, 링커가 병합한 뒤 `mcp:fp:<fingerprint>`로 바꾼다. `<via|->`는 via 값 또는 `-`다. `~/.claude.json`의 `projects[p].mcpServers` 선언은 via를 `claude-json`으로 쓴다. 이유: 프로젝트 `.mcp.json`과 같은 이름이면 겹치던 문제. `command`·`url`이 모두 없는 선언(transport unknown)은 5절의 고유 지문을 쓰고 병합에서 뺀다.
- Subagent: `agent:<tool>:<scope>:<via|->:<name>`
- Plugin: `plugin:<tool>:<installScope>:<pluginKey>`. `<installScope>`는 user/local/project 중 하나이고, 없으면 `-`다. 이유: 같은 키의 user·local 항목이 하나로 합쳐져 한쪽의 installPath·version이 사라지는 문제.
- HookGroup: `hook:<tool>:<scope>:<via|->:<event>:<index>`. Claude 프로젝트 `settings.local.json`의 hook은 via를 `local`로 쓴다(via가 없는 항목은 `-`). 이유: `settings.json`과 같은 이벤트·인덱스면 ID가 겹쳐 데이터가 덮이던 문제.
- ModelProvider: `provider:<tool>:<providerId>`

이유: 드래그 위치를 localStorage에 저장하므로 ID가 안정적이어야 한다.

### 병합 규칙
- 같은 id의 노드를 합칠 때 먼저 들어온 값이 있는 필드는 유지한다. `undefined`인 선택 필드만 나중 값으로 채운다. 이유: symlink로 연결된 공유 skill의 `.skill-lock.json` 출처 정보가 병합 순서에 따라 사라지던 문제.

### 관계
| 관계 | 의미 |
|---|---|
| `contains` | 카드 안의 블록 |
| `providedBy` | 플러그인이 제공하는 skill/MCP |
| `linksTo` | symlink 공유. Tier 3 도구 → 공유 저장소 링크를 포함한다(3절). |
| `references` | 지침의 import/참조 |
| `copiedFrom` | 복사본(정규화 후 해시·포함 비교, 5절) |
| `hookedBy` | 오케스트레이터 hook |
| `invokes` | 정의 본문의 호출문 |
| `readsFrom` | 도구가 기본 탐색 경로로 직접 읽는 skill 디렉터리. symlink 없이 생길 수 있다. 대상은 공유 저장소 또는 다른 도구 카드다(3절 "기본 탐색 경로"). |

카드 간 선으로 그리는 관계는 `linksTo`, `references`, `copiedFrom`, `hookedBy`, `invokes`, `readsFrom`뿐이다. `contains`와 `providedBy`는 카드 안 구조로만 표현한다.

## 5. 판정 규칙

### MCP 동일성
- 이름이 아니라 실행 지문(fingerprint)으로 판정한다.
  - local: `command` + `args`를 정규화한 값. 지문은 정제 전 값으로 계산한다.
  - remote: `host` + `pathname`만 쓴다. 쿼리·userinfo·fragment는 지문에 넣지 않는다. 이유: 비밀값이 지문 계산에 들어가지 않게 하기 위함(의도된 동작). 따라서 쿼리만 다른 remote 서버는 같은 지문이 될 수 있다.
  - transport unknown(`command`·`url`이 모두 없는 선언): 소유 도구·범위·via·이름을 넣은 선언별 고유 지문을 쓴다. 공유 병합과 이름 충돌 판정에서 제외한다. 이유: 서로 무관한 선언이 하나로 합쳐져 가짜 공유 MCP가 생기던 문제.
- 지문이 같으면 공유 MCP로 묶는다.
- 이름이 같은데 지문이 다르면 "이름 충돌" 경고를 표시한다(transport unknown 제외).
- 지문은 sha256 앞 16자만 저장한다.
- 표시용 `command`·`args`의 정제 규칙은 6절을 따른다.
- 도구별 MCP 형식이 서로 다르다. 어댑터가 각 형식을 읽어 같은 지문으로 정규화해야 한다.
  - Claude: command 문자열 + args + env
  - opencode: command 배열 + environment + type(local|remote)
  - Codex: TOML
  - Cursor/Antigravity: mcpServers
  - Gemini `settings.json`: mcpServers

### skill
- `realpath`로 중복을 제거한다.
- 같은 이름이지만 실체가 다르면 모두 표시하고 "중복" 경고를 붙인다.
- 실제 우선순위(어느 쪽이 이기는지)는 도구별 규칙을 확인하지 못했으므로 v1에서는 계산하지 않는다.
- 기본 탐색 경로(3절)로 읽는 skill은 도구의 skill 목록과 개수에 넣지 않는다. 중복 판정은 바뀌지 않는다.

### 지침 복사본
- 비교 전에 정규화한다: 줄바꿈을 통일하고, 앞뒤 공백을 제거하고, 연속 빈 줄을 축약한다.
- 판정:
  - 정규화 해시가 같으면 "일치".
  - 해시는 다르지만 복사본이 원본의 정규화 본문을 포함하면 "포함". 경고는 아니다.
  - 그 외는 "불일치" 경고.
- 비교 쌍은 고정 후보로 둔다: Codex `AGENTS.md`, Gemini `GEMINI.md` ↔ `~/.ai/AGENTS.md`. 관계 신뢰도는 추정(inferred)이다.
- 이유: 실환경의 세 파일(`~/.ai/AGENTS.md`, `~/.codex/AGENTS.md`, `~/.gemini/GEMINI.md`) 해시가 모두 달라, 단순 해시 비교는 항상 경고가 된다.

### 지침 import (`@import`)
- 저장·추적 대상은 다음 조건을 만족하는 경로 토큰뿐이다.
  - 확장자가 `.md`다.
  - `~/`, `./`, `../`로 시작하거나 `/`로 시작하거나 `/`를 포함한 상대경로다.
  - `://`를 포함하지 않는다.
  - `@scope/pkg` 형태가 아니다.
- 대상이 정규 파일일 때만 따라간다.
- 저장하는 경로의 홈은 `~`로 치환한다.
- 이유: 임의 파일(예: `~/.npmrc`)을 읽고 import 토큰 원문(URL userinfo 등)을 저장하던 문제.

### Orca 관계
오탐 가능성이 있어 확신 수준을 세 단계로 나눈다.
- **확정**(실선): 도구 설정이 hook/plugin을 실제로 참조한다.
- **가능**(점선): hook 스크립트만 존재한다.
- **호출 추정**(점선): `--agent <이름>`, `opencode run` 등 본문 패턴으로 추정한다. 근거 파일과 줄 번호를 표시한다. 오탐 가능성 때문에 "추정"이라고 부른다.
  - `--agent orca` 패턴의 대상은 오케스트레이터 노드 `orch:orca`다.

### 플러그인
- 설치 목록은 `~/.claude/plugins/installed_plugins.json`이다. 형식은 `{version: 2, plugins: {"name@market": [{scope, projectPath?, installPath, version, ...}]}}`다.
- 활성 버전은 `installPath`가 가리키는 항목이다. 이유: 캐시에 이전 버전이 남아 있다.
- 캐시의 나머지 버전은 "캐시 잔존"으로 개수만 표시한다.
- 활성 여부는 이 파일로 판정하지 않는다. 이유: installed_plugins.json에는 활성 필드가 없다. 대신 `settings.json`의 `enabledPlugins["name@market"]`을 전역 → 프로젝트 → `settings.local.json` 순으로 덮어써 판정한다. 어느 파일에도 없으면 "미지정"이다.
- 프로젝트 보기에서는 프로젝트 settings(`settings.json` → `settings.local.json`)에 명시된 `enabledPlugins` 값을 user 범위 플러그인에도 적용한다. 이 값이 전역 settings 값을 덮어쓴다. 전역 보기에는 프로젝트 값이 없으므로 전역 settings만 쓴다.
- 같은 키에 user/local 항목이 함께 있으면 각각 표시한다. 각 항목의 ID는 installScope를 포함한다(4절).
- Claude 플러그인의 `commands/`는 개수만 센다.
- Codex 플러그인 cache 매니페스트(`.codex-plugin/plugin.json`)는 description·version만 읽는다.

### hook
- 이벤트, matcher, 관리 주체만 저장한다. 적용 대상은 Claude Code 설정과 Codex `hooks.json`이다.
- 관리 주체는 마커로 판별한다: `KMUX_MANAGED_*`, `USAGE_BAR_MANAGED_*`, `ORCA_AGENT_HOOK_*`. 마커가 없으면 "사용자".
- 명령 원문은 저장하지 않는다. 이유: 수 KB 셸 코드이고 경로·포트를 포함한다.

## 6. 보안·프라이버시

- **어댑터별 화이트리스트**: 읽을 파일과 키를 명시한다. 목록에 없는 파일·키는 읽지 않는다. 예: `~/.claude.json`은 `mcpServers`, `projects.*.mcpServers`, `projects`의 키 이름만 읽는다. `userID`와 캐시 키는 무시한다. 화이트리스트가 1차 방어다.
- **`~/.claude.json` 투영**: 파싱 직후 화이트리스트로 투영하고 원본 참조를 버린다. 이유: 프로젝트 항목에 세션 첫 프롬프트 등 민감 키가 섞여 있다. 크기 상한은 기본 2MB이고, `~/.claude.json`만 50MB다.
- **파서 오류**: JSON.parse, smol-toml, yaml의 오류 메시지에는 원문 조각이 들어갈 수 있다. 그래서 오류는 `{code:'PARSE', line?, column?}`만 남기고, 원 메시지는 버리며 로그에도 남기지 않는다.
- **비밀값은 스캔 단계에서 버린다.** 키 이름과 "값 존재 여부"만 남긴다.
- **절대 열지 않는 파일** (거부 목록, 2차 방어):
  - 파일 이름(basename) 기준: `history*`, `auth.json`, `*oauth*`, `*key*.sh`, `*token*.json`, `*creds*`, `*credentials*`, `*accounts*.json`, `*.pem`, `installation_id`, `.env`, `*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm`.
  - 디렉터리 세그먼트 기준: `sessions`만. 이유: 이름에 key/oauth가 든 skill 폴더가 막히지 않게 하기 위해서다.
  - 경로 패턴: `projects/*.jsonl` 등 로그.
- **무시하는 파일**: 백업(`*.bak*`, `*.backup.*`)과 대체 프로파일.
- **본문 비저장**: 지침·skill 본문은 저장하지 않는다. 설명은 frontmatter의 `description`만 쓴다. 본문은 UI의 "파일 열기" 버튼으로 대신한다.
- **파일 열기**:
  - 파일은 `open -t`(텍스트 편집기)로, 디렉터리는 `open -R`(Finder 표시)로 연다.
  - `execFile`에 인자 배열만 넘긴다. 셸 문자열은 쓰지 않는다.
  - 허용 경로는 직전 스캔 결과에 등장한 경로로 한정한다.
  - 이유: 기본 `open`은 `.sh`를 터미널에서 실행할 수 있다.
- **파일 읽기**: SafeFs `readText`는 정규 파일만 읽는다(FIFO·장치·디렉터리는 거부). 이유: FIFO를 읽으면 프로세스가 끝나지 않는 문제. 스캔 대상 접근은 모두 SafeFs를 거친다. 어댑터·링커의 `node:fs` 직접 사용은 금지하며, CLI의 출력 파일 쓰기만 예외다.
- **지침 import**: 5절 `@import` 규칙을 따른다. 저장·추적 대상은 조건을 만족하는 경로 토큰뿐이다.
- **표시값 정제**: MCP 표시용 `command`·`args`에 다음을 적용한다. 과잉 정제는 허용하고 누출은 불허한다. 이유: 리뷰에서 mcp-remote `--header` 등 실사용 패턴이 원문으로 남는 것이 확인됨.
  - 민감 플래그: 플래그 이름에 `token`·`key`·`secret`·`password`·`auth`·`bearer`·`credential`·`cookie`·`session` 중 하나가 포함되면(대소문자 무시) 값을 `<redacted>`로 바꾼다. `--name value`와 `--name=value` 둘 다 적용한다.
  - `--header`·`-H`: 값 전체를 `<redacted>`로 바꾼다.
  - `NAME=value`: NAME이 민감 패턴이면 값을 `<redacted>`로 바꾼다.
  - `Authorization: …` 형태의 헤더: 값 부분을 `<redacted>`로 바꾼다.
  - args 안의 URL: userinfo·쿼리 값·fragment를 `<redacted>`로 바꾼다. host와 path는 남긴다.
  - 공백이 든 command 문자열: 공백 기준으로 나눠 위 규칙을 적용한다.
  - 기존 규칙도 유지한다: `sk-`, `ghp_`, `xox`, `AIza`, `eyJ` 접두 값과 32자 이상 고엔트로피 문자열.
  - `<redacted>`는 퍼센트 인코딩하지 않는다.
- **홈 경로는 `~`로 치환**한다. 출력 직전 최종 점검(final-guard)도 같은 치환을 한다. 경계 규칙: 홈 절대경로 다음 문자가 이름 문자(영숫자·`_`·`-`, 또는 영숫자가 뒤따르는 `.`)가 아닐 때를 경계로 본다.
- **`output/`은 gitignore** 대상이다. 이유: 경로와 도구 목록 자체가 개인 환경 정보다.
- **dev 서버**: `127.0.0.1`에만 바인딩하고, Host·Origin 헤더를 검사한다. 이유: DNS rebinding·CSRF 방지. 스캔은 GET, 파일 열기는 POST+JSON만 받는다.

## 7. UI

### 배치
- 상단: 오케스트레이터 영역
- 가운데: Tier 1 카드를 가로로 배치
- 하단: 공유 저장소와 공유 MCP
- 오른쪽: 접이식 Tier 2·3
- elkjs로 자동 배치하고 드래그를 허용한다. 위치는 localStorage에 저장하며, 저장에 실패해도 자동 배치로 동작해야 한다.

### 카드
- 기본은 접힌 상태이고, 섹션별 개수 배지를 보여준다. 예: Skills 23 · Agents 10 · MCP 3 · Plugins 10 · Hooks 16.
- 펼치면 카테고리 폴더 또는 출처별로 그룹을 나눈다.

### 묶음 카드 (Tier 3 공유 링크)
- 대상: `onlySkillsDir`가 참이고 `linkedToShared`가 `all`인 Tier 3 도구. `some`·`none`이거나 루트에 `skills` 외 항목이 있으면 묶지 않고 개별 카드로 둔다.
- 같은 `sharedStoreId`를 가진 대상 도구를 카드 하나로 묶는다. 제목은 "공유 skill 링크만 있는 도구 N개", 부제는 저장소 이름이다(저장소 노드가 없으면 저장소 ID).
- 카드 ID는 `group:tier3-linked:<sharedStoreId>`로 결정적이다. 이유: 드래그 위치를 localStorage에 저장하므로 ID가 안정적이어야 한다.
- 묶음 → 공유 저장소 선은 하나만 그리며, 개수 라벨은 묶인 도구 수다.
- 상세 패널은 묶인 도구 목록(이름·skill 수·루트 경로)을 보여준다. 스캔 노드가 아니므로 일반 상세 패널 대신 전용 패널을 쓴다.
- 필터 바의 "공유 링크 도구 묶기" 토글로 끄면 개별 카드로 돌아간다. 기본은 켬이고, 값은 localStorage에 저장한다. 저장·읽기가 실패하면 기본값으로 동작한다.
- 상단 "도구 수"는 묶기 전 실제 도구 수를 그대로 쓴다.
- 이유: 중복 카드로 보드가 가득 차는 문제를 줄이되, 토글로 개별 보기를 남겨 실제 구성을 확인할 수 있게 한다.

### 엣지
- 도구 단위로 묶은 엣지 하나에 개수 라벨을 붙인다.
- 항목별 상세는 상세 패널에서 본다. 이유: 항목별 handle은 구현·레이아웃 비용이 크다.
- 선 라벨 규칙: 도구 쌍마다 선 하나에 개수 라벨을 붙인다. 개수는 `readsFrom`을 뺀 실선 개수다. `readsFrom`만 있으면 라벨은 "기본 탐색", 둘 다 있으면 "N개 · 기본 탐색"이다. 선의 실선·점선은 쌍 안에서 가장 높은 신뢰도로 정한다.

### 상세 패널
이름, 설명, 출처 배지, 경로(`~`), 링크 원본, 이 항목을 쓰는 다른 도구, 추정 근거.
"기본 탐색 경로" 섹션은 이 노드와 연결된 `readsFrom` 행만 보여준다. 읽는 경로와 대상 카드, 확정·가능 등급, 탐색 경로를 표시하고, 행이 없으면 섹션을 숨긴다.

### 검색과 토글
- 검색: 일치 항목을 강조하고 해당 카드를 자동으로 펼친다.
- 토글: 노드 타입, 관계(확정만 / 추정 포함), 공유 항목만, 경고만.
- 도구 필터(`tools`)로 거를 때는 필터를 통과한 도구 카드가 `readsFrom`으로 읽는 대상 카드(공유 저장소 또는 다른 도구)도 함께 남긴다. 대상 카드가 빠지면 선이 끊기기 때문이다. 종류·이름·경고 필터에는 이 확장을 적용하지 않는다.

### 경고 5종
1. 끊어진 symlink
2. MCP 이름 충돌
3. 지침 복사본 불일치
4. skill 이름 중복
5. 어댑터 파싱 실패

상단에 요약 배지로 표시하고, 클릭하면 해당 위치로 이동한다.

### 프로젝트 선택
- 경로를 직접 입력하거나 최근 목록에서 고른다. 기본값은 "전역만"이다.
- 최근 목록의 출처: `~/.claude.json`의 projects 키 이름, Codex의 trust_level 경로. 경로만 읽는다.

### 기타
- UI 문구는 한국어로 쓰고, 도구명과 키는 원문 그대로 둔다.
- 라이트/다크는 시스템 설정을 따른다.

## 8. 미확정·후속

### 후속 (v1 범위 밖)
- skill 실제 우선순위 계산: v1 범위 밖.
- 정적 HTML 내보내기(`npm run export`): 2차.
- Linux 경로 지원: 2차.
- 여러 사람 환경 수집: 범위 밖.

### 구현 중 확인할 것
- I1. opencode `opencode.json`과 `.jsonc`가 함께 있을 때의 우선순위, 프로젝트 `.opencode/` 처리.
- I2. Codex의 프로젝트 단위 config.
- I3. Claude `@import`의 최대 깊이와 상대 경로 기준. 토큰 형식과 정규 파일 조건은 5절에서 정했다.
- I4. 프로젝트 `.mcp.json`의 활성 판정(`enabledMcpjsonServers` 등). 불확실하면 "미지정"으로 둔다.
- I5. plugin.json의 `skills`/`agents`/`hooks`/`mcpServers` 필드가 배열이거나 객체일 때의 의미.
- I6. Vite 8 미들웨어와 Vite 내장 host 검사의 순서.
- I7. Vitest 5 설정 API, xyflow 12와 React 19.3 조합.
- I8. 파서 오류에 원문 조각이 빠지는 결정(6절)이 실제 파서 출력에서 지켜지는지 테스트로 고정.
- I9. `~/.claude/skills/synced/`의 의미. v1은 미해석 디렉터리로 두고 개수만 센다.
- I10. Codex와 Orca의 실제 연결 위치(현재 추정).
- I11. `CLAUDE_CONFIG_DIR`은 미지원이며 README에 명시한다.
- I12. `~/.agents/.orca-skill-digests`를 "가능(possible)" 근거로 쓸지.
- I13. 프로젝트 레벨 기본 탐색 경로: opencode의 git worktree 상위 탐색, Codex의 `$CWD/.agents/skills`·`$CWD/../.agents/skills`·`$REPO_ROOT/.agents/skills`. v1은 홈 기준 경로만 다룬다(3절).
- I14. Codex `~/.codex/skills`가 현재 공식 문서에 없다. 스캔을 유지할지 결정한다.
- I15. `OPENCODE_DISABLE_CLAUDE_CODE_SKILLS`, opencode `permission.skill`, Codex `[[skills.config]]`를 반영하지 않는다. 반영하면 `readsFrom`의 등급과 생성 조건이 바뀐다.
- I16. Claude가 `~/.agents/skills`를 읽는지 확인하지 못했다.
- I17. symlink(`linksTo`)와 기본 탐색(`readsFrom`)이 같은 디렉터리를 가리킬 때 Codex에서 같은 skill이 두 번 보일 수 있다. 경고로 만들지 결정이 필요하다.
- I18. 문서 기준 도구 버전(opencode 1.18.x, codex-cli 0.172.x)을 재확인한다. 이 버전 값은 저장소 코드에 없고 작성 시 지정된 값이다.
