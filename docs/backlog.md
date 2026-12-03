# 백로그

리뷰에서 나온 비차단 항목과 후속 작업. 차단 항목(PII·시크릿 유출, 가드레일 위반, 틀린 결과·데이터 손상)만 커밋 전에 고치고, 나머지는 여기에 기록한다.

## 2026-12-03 readsFrom(기본 탐색 관계) 리뷰

- [ ] 1. **도구 필터와 다른 필터를 함께 쓸 때 기본 탐색 대상 카드가 조건 없이 남음**
  - 위치: `packages/viewer/src/graph/filter.ts:91-97`
  - 현상: 확장 조건 `keep.has(e.from)`이 소유 카드라서 남은 도구 카드도 포함한다. 그래서 `{tools:['opencode'], warningsOnly:true}`나 `kinds:['mcp-server']`와 함께 쓰면 경고가 없는 store 카드나 claude-code 카드가 빈 카드로 추가된다. design.md 7절에 적힌 "필터를 통과한 도구 카드", "종류·이름·경고 필터에는 적용하지 않는다"와 어긋난다.
  - 제안: 확장의 출발점을 `matches`를 직접 통과한 도구 노드로 제한하고, 조합 케이스 테스트를 추가한다. 그렇게 하지 않을 경우 design.md 문구를 고친다.
  - 출처: 양쪽

- [ ] 2. **확장으로 남은 대상 카드가 블록 없이 빈 카드로 보임**
  - 위치: `packages/viewer/src/graph/filter.ts:96`, `toFlow.ts` sections
  - 현상: 카드 안이 비어 있어 "저장소가 비어 있다"로 오해할 수 있다.
  - 제안: "기본 탐색 대상 · 항목 숨김" 표시나 개수 라벨을 붙인다.
  - 출처: reviewer

- [ ] 3. **'기본 탐색' 선 방향이 보드에 남지 않음**
  - 위치: `packages/viewer/src/graph/edges.ts:47-49`
  - 현상: source/target을 사전순으로 정렬하기 때문에 읽는 쪽이 어느 도구인지 보드에서 알 수 없고, 상세 패널에서만 보인다. 기존 linksTo와 같은 규칙이다.
  - 제안: 화살표 마커를 쓰거나 라벨에 방향을 표시한다.
  - 출처: opencode

- [ ] 4. **상세 패널이 필터를 적용하기 전의 전체 결과를 기준으로 함**
  - 위치: `packages/viewer/src/App.tsx:144`
  - 현상: 보드에 보이지 않는 대상이 "기본 탐색 경로" 행에 나온다. 기존 warnings 전달과 같은 패턴이다.
  - 제안: 의도된 동작인지 확정한 뒤 design.md 7절에 명시한다.
  - 출처: opencode

- [ ] 5. **confidence 배지가 inferred도 '가능'으로 표시함**
  - 위치: `packages/viewer/src/graph/NativeReadsSection.tsx:8-10`
  - 현상: 지금 레지스트리에는 inferred가 없어서 실제로는 영향이 없다.
  - 제안: '추정'을 별도로 분기하거나 기존 등급 라벨 매핑을 재사용한다.
  - 출처: 양쪽

- [ ] 6. **레지스트리 `source`가 출력되지 않고, confidence 순위 표가 중복됨**
  - 위치: `packages/scanner/src/core/native-skill-roots.ts:19`, `packages/scanner/src/linker/native-roots.ts:20,68`
  - 현상: possible인 이유(환경변수로 끌 수 있음)를 화면에서 알 수 없다. `RANK`와 viewer의 `CONFIDENCE_RANK`가 중복 정의돼 있다.
  - 제안: `evidence.note`에 source를 싣고, 순위 표를 schema 공용 상수로 둔다.
  - 출처: reviewer(중복 경로 관련 지적은 opencode)

- [ ] 7. **nativeReadsOf의 direction 정렬**
  - 위치: `packages/viewer/src/graph/nativeReads.ts:49`
  - 현상: 문자열 사전순이라 `readBy`가 `reads`보다 먼저 나온다. 실제 스캔에서는 노드마다 방향이 하나뿐이라 영향이 없다.
  - 제안: 방향을 고정 순위 맵으로 정렬하고, 정렬 순서를 테스트로 고정한다.
  - 출처: 구현 worker 자체 보고

## 문서 정리

- [x] CLAUDE.md의 "구조" 절에 있는 "현재는 설계 단계라 코드가 아직 없다"와 "명령 (예정 — 아직 코드 없음)"이 현재 상태와 맞지 않는다. 실제 명령(`npm run dev`, `dev:fixture`, `scan`, `test`, `typecheck`)에 맞게 갱신해야 한다. 출처: doc-editor 관찰. (처리 완료: 2026-12-03, CLAUDE.md 구조·명령 절 현행화)
