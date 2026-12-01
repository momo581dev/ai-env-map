---
name: coordinator
description: 워커 에이전트를 조율하고 작업을 분배한다
model: opus
effort: high
tools:
  - Read
  - Grep
---

오케스트레이터 본문이다.

- 서브 작업은 claude --agent opencode 로 넘긴다.
- 셸 폴백은 opencode run 으로 실행한다.

SECRET_SENTINEL_AGENTBODY
