# ai-env-map

로컬에 설치된 AI 도구(Claude Code, opencode, Codex CLI 등)의 구성 — skill, subagent, MCP, plugin, hook, 지침, 모델 — 과 도구 간 관계를 카드·블록 보드로 보여주는 **읽기 전용** 로컬 대시보드다. 설정 파일을 읽기만 하며 아무것도 쓰지 않는다.

## 요구 사항

- macOS (v1 공식 지원). 파일 열기는 macOS `open` 명령을 쓴다. Linux는 2차 범위다.
- Node.js 22.12 이상 (`package.json`의 `engines.node`: `>=22.12`)
- npm만 사용한다. yarn·pnpm·bun은 쓰지 않는다.

## 빠른 시작

```bash
npm install
```

```bash
npm run dev
```

브라우저에서 http://127.0.0.1:5173 을 연다. 페이지를 새로고침하거나 "다시 스캔" 버튼을 누르면 다시 스캔한다.

## 명령

| 명령 | 설명 |
|---|---|
| `npm run dev` | viewer 개발 서버를 `127.0.0.1:5173`에 띄운다. 현재 사용자의 홈을 스캔한다. |
| `npm run dev:fixture` | `fixtures/combined`의 가짜 홈을 `packages/viewer/.tmp/fixture-home`에 복사하고, 그 경로를 홈으로 삼아 띄운다. 실제 홈은 읽지 않는다. |
| `npm run scan -- [옵션]` | CLI로 스캔해 JSON을 낸다. 옵션은 아래 표. |
| `npm run export -- [옵션]` | 현재 스캔 결과와 뷰어를 하나의 독립 HTML 파일로 출력한다. 기본 경로는 `output/ai-env-map.html`. |
| `npm test` | Vitest 전체 실행. 파일 하나만 돌리려면 `npx vitest run <파일>`. |
| `npm run typecheck` | schema, scanner, viewer를 각각 `tsc --noEmit`으로 검사한다. |

`scan` 옵션:

| 옵션 | 설명 |
|---|---|
| `--project <path>` | 프로젝트 경로를 함께 스캔한다(전역 + 프로젝트). 존재하는 디렉터리여야 한다. 미지정 시 전역만 스캔한다. |
| `--out <file>` | 결과를 파일로 저장한다. 상위 디렉터리는 자동으로 만든다. 미지정 시 stdout으로 출력한다. |
| `--help` | 도움말을 출력한다. |

```bash
npm run scan -- --project ~/code/my-app --out output/scan.json
npm run export                                                  # output/ai-env-map.html 생성
npm run export -- --project ~/code/my-app --out output/app.html # 프로젝트 범위 포함 단일 HTML 생성
```

`export`로 만든 HTML 파일은 서버 없이 브라우저에서 바로 열 수 있으며(정적 스냅샷 모드), 검색·필터·자동 배치·상세 패널이 동일하게 동작한다. 서버가 필요한 "다시 스캔", 프로젝트 전환, "파일 열기" 버튼은 숨겨진다.

`~`는 셸이 펼친다. 알 수 없는 인자, 값 누락, 없는 프로젝트 경로는 종료 코드 2다. 어댑터 하나가 실패해도 종료 코드는 0이며, 실패 내용은 결과 JSON의 `errors`와 `warnings`에 들어간다. 예기치 못한 예외는 메시지 원문 없이 `스캔 실패: ...` 한 줄만 stderr에 내고 종료 코드 1이다.

## 화면에서 할 수 있는 것

- **카드 보드**: 도구, 오케스트레이터, 공유 저장소가 카드로 나오고 elkjs가 자동 배치한다. 카드는 접힌 상태로 시작하며, 헤더를 누르면 블록 목록이 펼쳐진다.
- **선**: 같은 도구 쌍의 관계는 선 하나로 묶고 `N개` 라벨을 붙인다. 실선은 설정에서 확정된 관계, 점선은 추정 관계다. 도구가 기본 동작으로 직접 읽는 공유 저장소나 다른 도구 카드는 '기본 탐색' 라벨로 표시하며, 개수에는 세지 않는다.
- **드래그와 배치 초기화**: 카드를 끌어 옮기면 위치가 브라우저 localStorage에 저장된다. 보드 하단 우측의 "배치 초기화"로 저장된 위치를 모두 지운다.
- **검색과 필터**: 이름 부분 일치(대소문자 무시)로 검색한다. "필터 펼치기"를 누르면 종류, 도구, "경고 있는 것만" 조건이 나온다.
- **공유 링크 도구 묶기**: 기본 켬. 공유 skill 링크만 가진 Tier 3 도구를 저장소별 카드 하나로 묶는다. 끄면 도구마다 개별 카드로 돌아간다. 설정은 localStorage에 저장된다.
- **경고 바**: 경고 종류별 개수를 보여준다. 누르면 목록이 펼쳐지고, 항목을 누르면 해당 노드가 선택된다. 경고는 끊어진 symlink, MCP 이름 충돌, 지침 복사본 불일치, skill 이름 중복, 어댑터 파싱 실패 5종이다. 오류 목록은 따로 표시한다.
- **프로젝트 보기**: 상단 입력란에 절대경로(`/…`) 또는 홈 기준 경로(`~/…`)를 넣고 "적용"을 누르면 전역과 그 프로젝트를 겹쳐 본다. 비우고 적용하거나 "전역 보기"를 누르면 전역만 본다. 최근 경로 5개를 기억한다. `~`는 서버가 현재 사용자 홈으로 펼치며, `~다른사용자/…` 형태는 지원하지 않는다.
- **상세 패널**: 노드를 누르면 종류, 설명, 출처, 연결된 경고, 경로를 보여준다. "기본 탐색 경로" 섹션은 도구가 기본 동작으로 직접 읽는 skill 경로와 그 경로를 읽는 도구를 확정·가능 등급과 함께 보여준다. 경로 옆 "파일 열기"는 텍스트 편집기로 열고, "Finder에서 보기"는 Finder에서 표시한다.
- **Tier 3 묶음 카드 상세**: 묶인 도구 목록(이름, skill 수, 루트 경로)을 보여준다.

## 지원 도구

`packages/scanner/src/registry.ts`와 각 어댑터 기준이다.

| 구분 | 대상 | 비고 |
|---|---|---|
| Tier 1 (전체) | Claude Code | `~/.claude/` 설정·agents·skills·plugins, `~/.claude.json`의 MCP 선언 |
| Tier 1 (전체) | opencode | `~/.config/opencode/opencode.jsonc` (JSONC) |
| Tier 1 (전체) | Codex CLI | `~/.codex/config.toml` (TOML), agents, skills, AGENTS.md, hooks |
| 오케스트레이터 | Orca | 설정 파일이 없어 흔적으로 추론한다. 앱 데이터(IndexedDB)는 읽지 않는다. |
| Tier 2 (MCP·지침만) | Cursor, Gemini/Antigravity, VS Code, Claude Desktop | 모두 MCP 설정을 읽는다. 지침은 Gemini(`GEMINI.md`)만, skill 개수는 Cursor·Gemini만 센다. |
| Tier 3 (자동 탐색) | 홈 1단계 dot 디렉터리 중 `skills/`가 있는 것 | 개별 skill은 개수만 센다. Tier 1·2 도구 루트, 공유 저장소, 일반 시스템 dot 디렉터리(`.config`, `.git` 등)는 제외한다. |
| 공유 저장소 | `~/.agents/skills`, `~/.ai` | `~/.ai/skills`는 존재할 때만 표시한다. |

## 무엇을 읽고 무엇을 읽지 않는가

- **읽기 전용**: 스캔 대상에는 쓰지 않는다. 파일을 쓰는 곳은 `--out` 결과 파일과 `dev:fixture`의 `.tmp` 복사본뿐이다.
- **화이트리스트 읽기**: 어댑터마다 읽을 파일과 키를 정해 두고, 목록에 없는 파일·키는 읽지 않는다. `~/.claude.json`은 파싱 직후 필요한 키만 남기고 원본 참조를 버린다.
- **절대 열지 않는 파일**: 파일명을 소문자로 바꾼 뒤 아래 중 하나에 해당하면 읽지 않는다.
  - 이름이 정확히 `auth.json`, `installation_id`, `.env`이거나 `.env.`·`history`로 시작하는 파일
  - 이름에 `oauth`, `creds`, `credentials`가 들어간 파일
  - `.json` 파일 중 이름에 `token` 또는 `accounts`가 들어간 파일, `.sh` 파일 중 이름에 `key`가 들어간 파일
  - 확장자가 `.jsonl`(위치 무관), `.pem`, `.sqlite`, `.sqlite-wal`, `.sqlite-shm`인 파일
  - 경로 중간에 `sessions` 디렉터리가 있는 파일

  백업 파일(이름에 `.bak` 또는 `.backup.`이 들어간 파일)과 대체 프로파일은 무시한다.
- **비밀값**: 값은 버리고 키 이름과 "값 존재 여부"만 남긴다. 파서 오류는 코드와 위치만 남기고 원 메시지는 버린다.
- **본문 미저장**: 지침과 skill 본문, hook 명령 원문은 저장하지 않는다. skill은 frontmatter의 `description`만 쓴다.
- **MCP 표시값 정제**: `command`·`args`에서 민감 플래그(token, key, secret, password, auth, bearer, credential, cookie, session)의 값, `--header` 값, `Authorization` 값, URL의 userinfo·쿼리·fragment를 `<redacted>`로 바꾼다. 과잉 정제는 허용하고 누출은 허용하지 않는 방침이다. MCP 동일성 판정에는 정제 전 값으로 계산한 지문의 앞 16자만 쓴다.
- **홈 경로**: 출력과 저장에서 홈 경로는 `~`로 바꾼다.
- **외부 전송**: 프로젝트 코드에는 외부 호스트로 나가는 네트워크 호출이 없다. viewer의 `fetch`는 모두 자기 서버의 `/api/*`를 부른다. `index.html`은 외부 스크립트나 폰트를 불러오지 않는다. 의존 패키지의 동작은 따로 확인하지 않았다.

## 로컬 서버 보안

- `127.0.0.1`에만 바인딩하고 포트는 5173으로 고정한다(`strictPort`).
- Host 헤더는 `127.0.0.1:5173`, `localhost:5173`만 허용하고, Origin은 같은 출처만 허용한다. 그 밖은 403이다.
- `/api/scan`은 GET만, `/api/open`은 POST와 `application/json`만 받는다.
- 파일 열기는 직전 스캔 결과에 나온 경로만 허용한다. 스캐너의 거부 목록을 한 번 더 검사하고, symlink 대상도 확인한다.
- `open`은 셸 문자열이 아니라 인자 배열로 실행한다. 파일은 `open -t`, 디렉터리와 Finder 보기는 `open -R`로 연다.

## 알아둘 점

- `output/`은 `.gitignore` 대상이다. 스캔 결과에는 경로와 도구 목록이 들어가므로 개인 환경 정보다. 결과 JSON이나 내보낸 HTML을 공유하거나 커밋하지 않는다.
- 스캐너(`packages/scanner`) 코드를 고친 뒤에는 `npm run dev`를 재시작해야 반영된다. 서버는 최초 스캔 때 scanner를 한 번 로드해 캐시하므로, Vite의 HMR이나 새로고침으로는 반영되지 않는다.
- 갱신은 수동이다. 파일 변경을 감시하지 않으므로 새로고침하거나 "다시 스캔"을 누른다.
- `CLAUDE_CONFIG_DIR` 환경 변수는 지원하지 않는다. 기본 경로만 읽는다.
- Orca 관계는 추정이 섞인다. 확정되지 않은 관계는 점선으로 그린다. 지침 복사본 비교도 추정 쌍(Codex `AGENTS.md`, Gemini `GEMINI.md` ↔ `~/.ai/AGENTS.md`)을 기준으로 한다.
- 같은 이름의 skill이 여럿이면 모두 보여주고 "중복" 경고만 붙인다. 실제 우선순위는 계산하지 않는다.
- '기본 탐색' 관계는 공식 문서 기준이다. 도구 버전과 환경변수 설정은 확인하지 않는다. 프로젝트 레벨 탐색 경로는 지원하지 않는다.
- 범위 밖: 여러 사람의 환경 수집, 설정을 쓰는 기능, 자동 감시(watch), Linux 지원(2차).

## 개발

패키지 구조:

- `packages/schema` (`@ai-env/schema`): 정규화 모델 타입. scanner와 viewer가 공유한다.
- `packages/scanner` (`@ai-env/scanner`): 도구별 어댑터, 러너, 링커, CLI.
- `packages/viewer` (`@ai-env/viewer`): Vite + React + React Flow 화면과 `/api/*` 개발 서버 미들웨어.

설계와 결정 이유의 단일 기준은 `docs/design.md`다. 구현 전에 먼저 읽는다.

테스트는 `fixtures/<도구>/`의 가짜 홈만 사용하며 실제 홈을 읽지 않는다. 픽스처에는 가짜 키 이름만 넣는다. 새 픽스처를 만들 때도 실제 값처럼 보이는 비밀값을 넣지 않는다.

## 라이선스

[MIT](LICENSE)
