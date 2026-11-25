# 청소부 보고 4 — docs·data·.claude

> 작성: 청소부(bozone-43), 2026-11-25. 읽기 전용. 이 파일만 썼다.
> 제외: `docs/spec` 이전 버전(보고 2에서 판단 필요로 올림), `docs/architecture/`·`docs/api/environment.md`·`docs/infra/ci-policy.md`(작업 트리 수정 중), `docs/superpowers/`(기록, 보고 1), `key-lifecycle.md`.

## 0. 요약
- **삭제 권장 0 / .old 권장 0 / 판단 필요 3**
- docs/erd·docs/api는 **원천과 어긋난 곳이 없다**(아래 §1).
- data/insurers 56개는 모두 시드 대상이다. 쓰지 않는 파일은 없다. 판단 필요는 템플릿 구버전 3개(§2).
- `.claude/`는 AGENTS.md §3·SPECS.md와 일치한다. `settings.json`·스킬 폴더·`settings.local.json`은 **프로젝트에 없다**(§3).

## 1. docs (드리프트)
| 대상 | 확인 | 결과 |
|---|---|---|
| docs/erd/* | `node tooling/erd/generate.mjs --check`(Node 22.23.5) | **"ERD가 커밋본과 같다"**(테이블 63, FK 125). 기본 셸 Node 22.14에서는 `ERR_UNKNOWN_FILE_EXTENSION`으로 실패한다. 드리프트가 아니라 **로컬 Node 버전 문제**다(`engines >=22.18`). 환경 참고 사항 |
| docs/api/* | `vitest run tooling/docs-api-check` | **8 passed.** README 색인과 파일 전수 일치, 문서가 가리키는 경로 중 없는 것 0건 |
| docs/api·infra·erd 문서의 옛 경로(`apps/`, `packages/ui|pdf|db|design-tokens`) | grep | 0건 |

## 2. data (템플릿·보험사)
**insurers**: 56개 JSON 모두 `back/jobs` seed-import가 `insurers/<code>.json`으로 읽는다. 미사용 파일 없음.

**claim-templates** (7개, 전부 `status: "draft"`):
| 파일 | 필드 수(추정, fields 길이) | 로드 | 테스트 참조 |
|---|---|---|---|
| non_life/v1 | 9 | web 번들·devSeed | 다수(back/api 테스트 10여 곳) |
| life/v1 → **v2** | 3 → 21 | 둘 다 로드 | v1·v2 모두 직접 참조 0 |
| pet/v1 → **v2** | 15 → 32 | 둘 다 로드 | v2만(claims-sensitive, sensitive-reentry) |
| liability/v0 → **v1** | 1 → 20 | 둘 다 로드 | 직접 참조 0 |
- `front/web/.../templates.ts`는 `*/v*.json`을 **전부 번들**하고 `devSeed`(`server.ts:66-74`)도 전부 게시본으로 넣는다. 그래서 어떤 파일도 "미사용"은 아니다.
- **판단 필요 (T1)**: `liability/v0`(1필드 스텁), `life/v1`(3필드), `pet/v1`(15필드)는 D-053 T3-2(11-22)에서 v2·v1이 새로 나와 대체된 **초안**으로 보인다. 아직 `draft`이고 운영 게시 전이라면 게시 후 불변(새 버전 규칙)에 걸리지 않아 제거 가능하다. 하지만 협업자 영역(`data/claim-templates/AGENTS.md`)이고, 웹 화면이 최신 버전만 고르는지 전체 목록을 보여주는지는 **미확인**이다. 전체를 보여준다면 구버전 초안이 사용자에게 노출된다.
- **판단 필요 (T2)**: 7개 모두 `draft`인데 devSeed는 이를 `published`로 넣는다. 의도된 개발용 동작이다. 운영 시드 때 `draft→published` 승격 절차가 문서화돼 있는지는 확인하지 않았다.

## 3. .claude
| 항목 | 결과 |
|---|---|
| `.claude/agents/*.md` 10개 | architect·code-reviewer·coder·debugger·designer·devops·doc·master·researcher·web-tester. **AGENTS.md §3 표·SPECS.md 에이전트 목록(10개)과 일치.** 표에 없거나 참조되지 않는 정의 0건 |
| 정의 내 낡은 경로 | `roadmap.old`·`stack-proposal.old`로 이미 정정돼 있다. 낡은 경로 0건 |
| `.claude/skills/`·`settings.json` | **없음.** 권한 항목 정리 대상 없음 |
| `.claude/settings.local.json` | **존재하지 않음**(`.gitignore:11`에 등록만 돼 있다) |
| 판단 필요 (C1) | 전역 `~/.claude/agents/`에 `coder.md`·`debugger.md`(프로젝트 정의와 **같은 이름**), `info-researcher.md`, `reviewer.md`가 있다. 프로젝트 정의가 우선하지만 `reviewer`·`info-researcher`는 AGENTS.md 표에 없는 전역 에이전트라 bozone 작업에서 호출될 수 있다. 사용자 영역이라 내용은 읽지 않았다(이름만 확인) |

## 4. 한계
- 템플릿 fields 수는 `fields`/`sections` 배열 길이로 센 추정치다.
- 웹 템플릿 선택 화면이 버전을 어떻게 고르는지는 코드를 읽지 않았다(T1의 핵심 미확인).
