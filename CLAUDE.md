# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트 요약

로컬에 설치된 AI 도구들(Claude Code, opencode, Codex CLI 등)의 구성 — skill, subagent, MCP, plugin, hook, 지침, 모델 — 과 도구 간 관계(오케스트레이터→worker, 공유 skill/MCP/지침)를 카드·블록 보드로 보여주는 로컬 대시보드다. 완전 읽기 전용이며, 동료가 clone해 자기 환경에서 쓰는 범용 도구다. 갱신은 수동 새로고침이고, 여러 사람 환경 수집은 범위 밖이다.

상세 설계와 결정 이유는 [`docs/design.md`](docs/design.md)가 단일 기준이다. 구현 전에 반드시 읽는다.

## 구조

TypeScript npm workspaces 모노레포(Node `>=22.12`).

- `packages/schema` (`@ai-env/schema`): 정규화 모델 타입. scanner·viewer가 공유하며, 둘은 서로의 구현에 의존하지 않는다.
- `packages/scanner` (`@ai-env/scanner`): 도구별 `Adapter`. 홈 경로를 인자로 받는다(테스트용).
- `packages/viewer` (`@ai-env/viewer`): Vite + React + React Flow(`@xyflow/react`), 자동 배치 elkjs. dev 서버가 scanner를 호출해 새로고침=재스캔.
- `fixtures/<tool>/`: 테스트용 가짜 홈 디렉터리.
- 패키지는 빌드 없이 TS 소스를 `exports`로 직접 소비한다.

### 어댑터 계약

- `detect()`: 설치 여부.
- `scan(scope)`: 정규화 결과.
- 미설치는 "미설치", 파싱 실패는 "오류(경로·이유)"로 표시하고 다른 어댑터는 계속 진행한다.

### 정규화 모델

- 노드: `Tool`, `Orchestrator`, `SharedStore`, `Subagent`, `Skill`, `McpServer`, `Plugin`, `HookGroup`, `Instruction`, `ModelProvider`.
- 관계: `contains`, `providedBy`, `linksTo`, `references`, `copiedFrom`, `hookedBy`, `invokes`, `readsFrom`.
- 노드 ID는 design.md 4절 규칙(`tool:`, `skill:<realPath>` 등)을 따른다. 드래그 위치 저장 키다.

### 지원 범위

- v1 공식 지원 플랫폼은 macOS다(Linux는 2차).
- Tier 1(전체 어댑터): Claude Code, opencode(JSONC), Codex CLI(TOML).
- 오케스트레이터: Orca(흔적 추론만, 앱 데이터 IndexedDB는 읽지 않음).
- Tier 2(MCP·지침만): Cursor, Gemini/Antigravity, VS Code, Claude Desktop.
- Tier 3: 홈 1단계 dot 디렉터리 중 `skills/`가 있는 것을 자동 탐색해 "감지됨 · skill N개"로 접어서 표시. Tier 1·2 도구 루트와 공유 저장소 루트는 제외.
- Tier 3 공유 링크: `skills/` 항목이 공유 저장소 symlink면 도구 → 저장소 `linksTo`(confirmed). 루트가 `skills/`뿐이고 항목 전부가 링크된 도구는 viewer에서 저장소별 묶음 카드 하나로 접는다(필터 바 토글로 끔). 상세는 design.md 3·7절.
- 공유 저장소: `~/.agents/skills`, `~/.ai/`(`~/.ai/skills`는 존재할 때만 표시).
- 범위(scope): 기본 전역, 프로젝트 경로 지정 시 전역+프로젝트를 겹쳐 출처 배지로 구분. 전역 보기에서는 다른 프로젝트 전용(local) 플러그인을 숨긴다.

## 명령

```bash
npm run dev                                              # viewer dev 서버 (127.0.0.1:5173, 실제 홈 스캔)
npm run dev:fixture                                      # fixtures/combined 가짜 홈으로 띄움 (실제 홈 미접근)
npm run scan -- --project <path> --out output/scan.json  # 스캔 결과를 JSON으로 출력 (--out 없으면 stdout)
npm run export -- --out output/ai-env-map.html     # 현재 상태를 단일 정적 HTML 파일로 출력 (기본: output/ai-env-map.html, --project 지원)
npm test                                                 # Vitest 전체 실행
npx vitest run <파일>                                     # 단일 테스트 실행 (Vitest)
npm run typecheck                                        # schema·scanner·viewer를 tsc --noEmit으로 검사
```

스캐너(`packages/scanner`) 코드를 고친 뒤에는 `npm run dev`를 재시작해야 반영된다. 서버가 최초 스캔 때 scanner를 캐시하므로 HMR이나 새로고침으로는 반영되지 않는다.

## 불변 규칙

- 읽기 전용: 스캔 대상(사용자 홈의 도구 설정)에 어떤 것도 쓰지 않는다.
- 화이트리스트 읽기(1차 방어): 어댑터마다 읽을 파일·키를 명시한다. 목록에 없는 파일·키는 읽지 않는다 (예: `~/.claude.json`은 `mcpServers`, `projects.*.mcpServers`, `projects` 키 이름만). `~/.claude.json`은 파싱 직후 화이트리스트로 투영하고 원본 참조를 버린다.
- 비밀값 비저장: 스캔 단계에서 버리고 키 이름과 "값 존재"만 남긴다. 파서 오류는 `{code:'PARSE', line?, column?}`만 남기고 원 메시지는 버린다. MCP 표시값은 design.md 6절의 정제 규칙을 따르며, 과잉 정제는 허용하고 누출은 허용하지 않는다.
- 파일 읽기: SafeFs `readText`는 정규 파일만 읽는다(FIFO·장치·디렉터리 거부). 스캔 대상 접근은 모두 SafeFs를 거치며, 어댑터·링커의 `node:fs` 직접 사용은 금지한다(CLI의 출력 파일 쓰기만 예외). design.md 6절.
- 절대 열지 않는 파일(2차 방어): basename 기준 `history*`, `auth.json`, `*oauth*`, `*key*.sh`, `*token*.json`, `*creds*`, `*credentials*`, `*accounts*.json`, `*.pem`, `installation_id`, `.env`, `*.sqlite`, `*.sqlite-wal`, `*.sqlite-shm`; 디렉터리 `sessions/`; 로그 `projects/*.jsonl`. 백업(`*.bak*`, `*.backup.*`)과 대체 프로파일은 무시한다.
- 본문 비저장: 지침·skill 본문은 저장하지 않고 frontmatter `description`만 쓴다. hook은 이벤트·matcher·관리 주체만 저장하고 명령 원문은 저장하지 않는다.
- 파일 열기: `open -t`(파일)·`open -R`(디렉터리)을 `execFile` 인자 배열로만 실행한다. 셸 문자열은 쓰지 않으며, 직전 스캔 결과에 등장한 경로만 허용한다.
- 홈 경로는 출력·저장 시 `~`로 치환한다.
- dev 서버는 `127.0.0.1`에만 바인딩하고 Host·Origin 헤더를 검사한다. 스캔은 GET, 파일 열기는 POST+JSON만 받는다.
- `output/`은 gitignore 대상이다(경로·도구 목록이 개인 환경 정보).
- 테스트는 `fixtures/`의 가짜 홈만 사용한다. 실제 홈을 읽는 테스트를 만들지 않는다. 픽스처에는 가짜 키 이름만 넣는다. 비밀값 센티널(`SECRET_SENTINEL_` 접두 문자열, `API_KEY="dummy"`)은 출력 전체에 없어야 한다.
- npm만 사용한다(yarn/pnpm/bun 금지). 글로벌 설치 금지 — `npx` 또는 프로젝트 로컬 devDependencies를 쓴다.
- 테스트·픽스처에 시크릿 형태의 값을 새로 만들지 않는다(키·토큰·비밀번호 형태 값, 시크릿 이름의 env·헤더에 값 대입 포함). 정제·마스킹 동작 테스트는 새로 작성하지 않는다. 기존 센티널 테스트는 유지한다.

## 판정 규칙 요약

- MCP 동일성은 이름이 아니라 실행 지문(local=`command`+`args` 정규화, remote=`url`의 `host`+`pathname`, 쿼리·userinfo·fragment 제외)으로 판정한다. 지문이 같으면 공유 MCP, 이름이 같고 지문이 다르면 이름 충돌 경고. 지문은 정제 전 값으로 계산해 sha256 앞 16자만 저장하고, 표시용 args의 민감값은 `<redacted>`로 가린다.
- transport를 알 수 없는 선언(`command`·`url` 모두 없음)은 선언마다 고유 지문을 받아, 공유 병합과 이름 충돌 판정에서 뺀다.
- skill은 `realpath`로 중복을 제거한다. 같은 이름 다른 실체는 모두 표시하고 중복 경고를 붙인다. 우선순위 계산은 v1에서 하지 않는다.
- 지침 복사본은 줄바꿈·공백·연속 빈 줄을 정규화한 뒤 해시를 비교한다. 같으면 일치, 복사본이 원본 본문을 포함하면 포함(경고 아님), 그 외는 불일치 경고.
- 지침 `@import`는 `.md` 경로 토큰 중 정규 파일만 따라간다(토큰 조건은 design.md 5절). 최대 깊이는 미확정이며 design.md 8절 I3에 남아 있고, 수치는 정하지 않는다.
- 같은 id의 노드가 여러 번 나오면 먼저 나온 값을 유지하고, 뒤의 값은 `undefined`인 선택 필드만 채운다.
- 플러그인은 `~/.claude/plugins/installed_plugins.json`의 `installPath`를 활성 버전으로 본다(캐시 잔존 버전은 개수만). 활성 여부는 `settings.json`의 `enabledPlugins`를 전역 → 프로젝트 → `settings.local.json` 순으로 덮어써 판정하고, 어디에도 없으면 "미지정"이다.
- 플러그인 노드 ID는 `plugin:<tool>:<installScope>:<pluginKey>`다. `installScope`(user/local/project)가 없으면 `-`이며, 같은 키의 user·local 항목은 합치지 않고 각각 노드로 둔다.
- 프로젝트 보기에서는 프로젝트 settings(`settings.json` → `settings.local.json`)의 `enabledPlugins` 값이 전역 settings 값을 덮어쓰며, user 범위 플러그인에도 적용된다.
- Orca는 설정 파일이 없어 흔적으로 추론하며 세 단계로 나눈다: 확정(실선, 도구 설정이 hook/plugin을 실제 참조) / 가능(점선, hook 스크립트만 존재) / 호출 추정(점선, 본문 패턴, 근거 파일·줄 번호 표시).
- 카드 간 선은 `linksTo`/`references`/`copiedFrom`/`hookedBy`/`invokes`/`readsFrom`만 그린다. 도구 단위로 묶고 개수 라벨을 붙인다.
- 기본 탐색(`readsFrom`)은 `packages/scanner/src/core/native-skill-roots.ts` 레지스트리 경로만 쓴다. 출발 도구가 installed이고 대상(공유 저장소 노드, 또는 installed 도구의 디렉터리)이 있을 때만 엣지를 만든다. 등급은 끌 방법이 문서상 없으면 확정, 환경변수 등으로 끌 수 있으면 가능이다. 기본 탐색으로 읽는 skill은 도구의 skill 개수에 넣지 않는다. 상세는 design.md 3절.
