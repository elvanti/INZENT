# `.old` 표식 후보 조사

> 작성: tester 세션(읽기 전용 조사), 2026-11-20. 규칙은 ARCHITECTURE.md §9와 AGENTS.md §11을 따른다. 이 문서만 썼고 저장소의 다른 파일은 바꾸지 않았다.
> 제외: R10 이동 중인 front/·back/·apps/·packages/{ui,design-tokens,pdf,db}의 **소스**는 빼고, README 등 문서만 봤다. shared 모듈의 사용 여부를 셀 때만 front/·back/ 소스를 읽었다(읽기만 했다).
> 분류
> - **활성**: 현재 참조되거나 갱신되는 것
> - **기록**: 성격상 고치지 않는 이력 문서. 그 자리에 둔다
> - **.old 후보**: 대체되었거나 쓰지 않지만 참고할 가치가 있는 것
> - **삭제 후보**: 산출물·임시 파일·중복
> - **incubating 예정**: D-040의 shared 미연결 모듈
>
> 표식 넣기·빼기는 Master만 한다(§9).

## 0. 요약

- **.old 후보 14개**
  - 문서 4개: `plan/roadmap.md`, `plan/stack-proposal.md`, `design/tokens.draft.json`, `.github/pull_request_template.md`
  - test/poc 하위 PoC 10개: 엔진이 제품에 연결됐거나 제품 코드로 대체된 것
- **삭제 후보 1개**: 빈 `logs/` 디렉터리(추적 파일 0개)
- **incubating 예정 12개**: D-040 목록과 같다. 다만 `signing-links`는 web이 **라벨·타입 2개만** 쓴다. 엔진 함수는 미사용이다(§3).
- **shared에서 아무도 import하지 않는 파일: 0개**다. 모든 파일이 배럴(`index.ts`)이나 다른 모듈에서 import된다. 다만 `schemas.ts`·`time/`는 앱 직접 사용이 0이고 shared 내부에서만 쓴다. 활성(lib)으로 분류했다.
- **활성인데 최신 결정과 충돌하는 문서 3개**(.old 대상이 아니라 갱신 대상이다)
  - `SPECS.md:60`: 상태관리가 아직 "TanStack Query + Zustand"다. D-041은 RTK + RTK Query다.
  - `plan/extensibility.md` §8: 경계 그림이 apps/·packages/ 기준이다. D-039·D-040과 맞지 않는다. 대체 문서는 ARCHITECTURE.md §4.2다.
  - `front/web/README.md`: 화면 목록이 낡았다("준비 중", 가짜 로그인). R13 대상이다.
- **test/poc/ 폴더 자체는 활성이다.** AGENTS.md §6.2에서 협업자의 주 작업 폴더이고, `probe → test/poc` 규칙이 있으며, incubating 엔진의 유일한 소비자다. 폴더 전체를 `test/poc.old/`로 만들면 안 된다. PoC 단위로 표식할 것을 권한다.

## 1. 사용한 명령 (재현용)

```sh
# 대상 목록(추적+미추적, node_modules·dist 제외)
git ls-files -co --exclude-standard | grep -vE '(^|/)(node_modules|dist)/' > all.txt
# 디렉터리별 파일 수·마지막 커밋
for d in plan info code debug design docs review test/poc test/web tooling data logs; do git ls-files $d | wc -l; git log -1 --format=%cs -- $d; done
# 파일별 마지막 커밋 + 다른 파일의 언급 수(경로 또는 파일 이름, README 등 흔한 이름은 경로로만): scratchpad의 refs.mjs
git log -1 --format=%cs -- <경로>
# 활성 문서·설정·코드에서 후보 경로를 언급하는지(zsh 배열로 파일 지정)
grep -rlF "<후보 경로>" AGENTS.md ARCHITECTURE.md SPECS.md REFACTOR_PLAN.md plan/{decisions,tasks,progress,schema,scope-draft}.md \
  front/web/README.md front/pdf/README.md packages/crypto-core/README.md docs/infra/ci-policy.md .claude/agents \
  eslint.config.mjs vitest.config.mjs .prettierignore .github tooling packages/shared/{src,test} front/web/src back
# 최신 결정과 충돌: 
grep -n "TanStack\|Zustand\|RTK" plan/stack-proposal.md SPECS.md ARCHITECTURE.md
sed -n 195,222p plan/extensibility.md
# shared 모듈 사용처: (1) 상대 import 해석 → 모듈별 import한 쪽(barrel/test/다른 모듈)
#                   (2) 모듈별 export 이름 × front/·back/의 `import {…} from '@bozone/shared'` 이름 대조 (scratchpad의 mods.mjs·sym.mjs)
# test/poc: 각 하위 폴더의 README 첫 줄, 대응 shared 모듈 유무, 마지막 커밋, git log 작성자
git log --format="%an" -- test/poc | sort | uniq -c
# .old 표식이 깨뜨릴 로더
sed -n 43,60p back/api/src/server.ts; sed -n 1,10p front/web/src/features/claims/templates.ts
```

- "언급 수"는 문자열 일치 기준이라 우연히 일치한 것이 섞일 수 있다(추정치).
- 이력 문서(review/·code/·plan/log/)가 언급하는 것은 활성 근거로 치지 않았다.

## 2. 분류 표

### 2.1 루트·설정

| 경로 | 분류 | 근거 | 대체 문서 | 표식 이름 제안 |
|---|---|---|---|---|
| AGENTS.md, ARCHITECTURE.md, REFACTOR_PLAN.md | 활성 | 2026-11-20 갱신, 언급 38·21·7 | — | — |
| SPECS.md | 활성(**갱신 필요**) | 언급 27. 그러나 :60 상태관리가 D-041과 충돌하고, :59 토큰 경로는 R10에서 바뀐다 | — | — |
| REFACTOR_PROCESS.md | 활성(과정 로그) | 2026-11-20 갱신, PLAN에서 링크 | — | — |
| env.md | 활성(커밋 금지) | .gitignore:31, back/api/src/config.ts 등 14곳 언급 | — | — |
| key-lifecycle.md | **사용자 결정** | 미추적이고 "(개인 메모)"라고 적혀 있다. plan/tasks.md·refactor 2곳이 언급. 사용자 개인 파일이라 분류하지 않았다 | — | — |
| .github/pull_request_template.md | **.old 후보** | 2026-11-18 main 일자 운영 전환(AGENTS §6.1)으로 PR을 만들지 않는다. 작업 트리에 커밋 안 된 수정 1줄이 있다(누가 고쳤는지 확인 필요). 언급은 plan/tasks.md 1곳 | AGENTS.md §6.1(커밋 메시지에 검증 기록) | `.github/pull_request_template.old.md`(GitHub가 더는 템플릿으로 인식하지 않는다. 이것이 원하는 효과다) |
| .github/workflows/ci.yml `branch-name` job | 활성(참고) | `pull_request` 트리거에서만 돈다. PR이 없으면 실행되지 않는다. 파일 일부라 .old 대상이 아니다. old-guard TASK에서 정리 여부를 판단한다 | — | — |
| .claude/agents/*.md (10개) | 활성 | 작업 트리에서 수정 중(Master 영역) | — | — |
| .githooks/pre-push | 활성 | package.json prepare에서 설치 | — | — |

### 2.2 plan/

| 경로 | 분류 | 근거 | 대체 문서 | 표식 이름 제안 |
|---|---|---|---|---|
| plan/decisions.md | 활성 | 2026-11-20, 언급 21, D-037~041 원천 | — | — |
| plan/tasks.md | 활성 | 2026-11-20, 언급 21, REFACTOR 트랙 포함 | — | — |
| plan/progress.md | 활성 | 2026-11-19, AGENTS §7 세션 재개 파일 | — | — |
| plan/schema.md | 활성 | 2026-11-18, 언급 76(코드 주석이 절 번호를 인용) | — | — |
| plan/scope-draft.md | 활성 | 2026-11-18 v0.7+, 언급 16, 기능 ID(F01·S05 등)의 원천 | — | — |
| plan/extensibility.md | 활성(**§8 갱신 필요**) | 2026-11-18. 코드 주석이 E1~E9·R1~R9 절을 인용한다(tooling/eslint/boundaries.mjs, shared/src/codes.ts·roles.ts·rbac/catalog.ts·templates/dsl.ts 등). 통째로 .old하면 코드 주석 링크가 끊긴다. §8 경계 그림만 D-039·D-040과 충돌한다 | §8 → ARCHITECTURE.md §4.2 | 문서 전체는 활성으로 두고, §8 머리에 "→ ARCHITECTURE.md §4.2로 대체" 한 줄을 다는 것을 권한다(추정) |
| plan/roadmap.md | **.old 후보** | 마지막 커밋 2026-11-11 v0.2. M0~ 마일스톤의 상태가 11-11 시점에 멈춰 있다. 실행 순서는 D-037(J2)·REFACTOR_PLAN §5·tasks.md REFACTOR 트랙으로 옮겨 갔다. 다만 AGENTS.md §2(planner 쓰기 영역)·§7 상태표와 .claude/agents/architect.md:10이 "로드맵 단일 파일"로 지정한다 → **옮기면 그 세 곳을 같이 고쳐야 한다** | REFACTOR_PLAN.md §5(단계), plan/tasks.md(TASK 상태) | `plan/roadmap.old.md` (Master·사용자 결정: 오픈 후 로드맵을 새로 쓸지, 이 파일을 갱신할지) |
| plan/stack-proposal.md | **.old 후보** | 마지막 커밋 2026-11-11 v0.5. §0·§2의 상태관리(TanStack+Zustand, D-015)는 D-041로 개정됐다. §9 리포 구조(apps/·packages/)는 D-039·ARCHITECTURE §0과 충돌한다. 확정 스택은 SPECS.md 기술스택 절에 반영돼 있다(§12 "SPECS 반영 상태"). SPECS.md·AGENTS.md·decisions·schema가 링크한다 | SPECS.md 기술스택, ARCHITECTURE.md §0·§4, plan/decisions.md | `plan/stack-proposal.old.md`. 링크 4곳을 갱신해야 한다(§4). 제안 근거(후보 비교)는 참고 가치가 있어 삭제하지 않는다 |
| plan/log/2026-11-{11,18,20}_master-session.md | 기록 | 날짜별 Master 로그 | — | — |

### 2.3 info/ · code/ · debug/ · design/ · docs/

| 경로 | 분류 | 근거 | 대체 문서 | 표식 이름 제안 |
|---|---|---|---|---|
| info/ (11개, 2026-11-03~11) | 기록 | 날짜가 붙은 조사 노트. `blockers.md`(언급 10)는 researcher 산출 위치라 활성이다(AGENTS §3) | — | — |
| info/blockers.md | 활성 | AGENTS §3 researcher "막힌 점은 info/blockers.md". 마지막 커밋 11-04로 오래됐지만 지정된 위치다 | — | — |
| code/ (10개: TASK-*.md, R03a·R03d-e, collab-guardrails) | 기록 | coder 구현 메모(TASK 단위), 성격상 고치지 않는다 | — | — |
| debug/ (3개, 2026-11-11~13) | 기록 | 날짜가 붙은 디버그 기록 | — | — |
| design/DESIGN_SPEC.md | 활성 | 언급 14. `front/design-tokens/scripts/check-spec.mjs:16`이 읽는다(CI `tokens:check:spec`) | — | — |
| design/tokens.draft.json | **.old 후보** | `front/design-tokens/tokens.json`과 **바이트가 같다**(`cmp` 확인). 원천은 tokens.json이다(SPECS:59). draft를 읽는 CI·스크립트는 없다. 읽는 곳은 `review/scripts/verify_design_tokens.py`(기록)뿐이다. `.prettierignore` 주석과 decisions가 언급한다 | front/design-tokens/tokens.json | `design/tokens.draft.old.json`(.prettierignore 주석 갱신) |
| docs/infra/ci-policy.md | 활성 | 언급 6, CI 정책 원천. R10 경로 갱신 필요(R10-paths §3) | — | — |
| docs/superpowers/specs/*.md (15개), plans/*.md (13개) | 기록 | 2026-11-17~18 협업자(ELVAN) 엔진 작업의 설계·계획서. 날짜가 붙어 있고, 해당 기능은 구현·머지됐다. `m2a-audit-design`은 언급 0이지만 TASK-013 설계 기록이다 | — | — |

### 2.4 review/ · test/web · tooling/ · data/ · logs/

| 경로 | 분류 | 근거 | 대체 문서 | 표식 이름 제안 |
|---|---|---|---|---|
| review/*.md (39개) | 기록 | 날짜·PR·TASK 단위 검수 보고서 | — | — |
| review/scripts/ (10개: probe·verify 스크립트와 출력) | 기록 | 보고서가 인용하는 증거다. 다시 실행할 일은 없다(경로가 R10 전 기준). eslint·prettier에서 이미 제외(`review/`) | — | — |
| test/web/2026-11-12_TASK-020/, 2026-11-13_TASK-020b/ (8개) | 기록 | 날짜가 붙은 web-tester 점검 스크립트·보고. 경로는 R10 전 기준 | — | — |
| tooling/csp-check/, tooling/eslint/, tooling/seed-validate/ | 활성 | CI·lint·vitest가 사용한다 | — | — |
| tooling/templates/ | 활성 | 2026-11-20 신규, AGENTS §11 "새 파일은 tooling/templates/ 골격으로" | — | — |
| data/claim-templates/{life,non_life,pet}/v1.json, liability/v0.json | 활성 | api devSeed·web 번들·seed-validate·테스트가 읽는다(언급 27·27·27·3) | — | — |
| data/claim-templates/{AGENTS,CLAUDE}.md | 활성 | 협업자 작업 규칙(AGENTS §6.2) | — | — |
| logs/ | **삭제 후보** | 빈 디렉터리다(추적 파일 0, 2026-11-03 생성). 참조는 `.prettierignore:9` 한 곳뿐이다. git은 빈 디렉터리를 추적하지 않으므로 로컬에만 있다 | — | 삭제(로컬). .prettierignore:9는 남겨도 무해 |

### 2.5 이동 대상 패키지 등의 문서

| 경로 | 분류 | 근거 | 대체 문서 | 표식 이름 제안 |
|---|---|---|---|---|
| front/web/README.md (구 apps/web, 2026-11-13) | 활성(**낡음**) | 화면 표가 낡았다(`/customers`·`/claims` "준비 중", 개발용 가짜 로그인). 지금은 실제 화면·로그인이 있다. 이미 R13("front/web/README.md 갱신")에 잡혀 있다. 패키지 README가 없어지면 안 되므로 .old가 아니라 갱신한다 | — | (선택) 갱신 전 원본 보관이 필요하면 `front/web/README.old.md`. 추천하지 않는다(git 이력으로 충분) |
| front/pdf/README.md (구 packages/pdf, 2026-11-19) | 활성 | 실행 명령 경로만 R10에서 갱신 | — | — |
| packages/crypto-core/README.md | 활성 | 2026-11-18 | — | — |
| packages/shared/{AGENTS,CLAUDE}.md | 활성 | 협업자 규칙 | — | — |
| packages/shared/src/*/README.md (templates·coverage-analysis 등) | 활성 | 엔진 설명. `templates/README.md`·`coverage-analysis/README.md`는 test/poc 경로를 링크한다(§4) | — | — |

### 2.6 test/poc/ (폴더 자체는 활성, 하위 PoC 단위)

공통 사항:
- 전부 루트 pnpm 워크스페이스 밖의 독립 npm 프로젝트다(`package-lock.json` 22개). CI·lint·prettier·vitest에서 이미 제외된다(eslint `test/`, prettier `test/`, vitest include에 없음).
- 작성자 커밋 수: ELVAN 18, osqtr 6, elvanti 4, FAIRPAIR92 3. 협업자 소유가 많으므로 **표식 전에 작성자 동의를 받아야 한다(사용자 결정)**.
- "엔진 연결됨"은 앱(front/·back/)이 그 shared 모듈의 export를 import한다는 뜻이다(§3).

| 경로 | 분류 | 근거 | 대체 | 표식 이름 제안 |
|---|---|---|---|---|
| test/poc/CLAUDE.md, AGENTS.md | 활성 | 협업자 규칙 | — | — |
| test/poc/claim-wizard/ (2026-11-12, 52개) | **.old 후보** | README에 "제품 코드가 아니다… 실제 화면은 apps/web(TASK-063~065)". 실제 화면이 front/web/features/claims에 있다. front/web/README.md·plan/progress.md·shared/src/templates/README.md가 링크한다 | front/web/src/features/claims | `test/poc/claim-wizard.old/` |
| test/poc/coverage-analysis/ (2026-11-13) | **.old 후보** | 엔진이 web에 연결됐다(coverage-analysis export 6개 사용, `/coverage` 화면). front/web/README.md·shared/src/coverage-analysis/README.md가 링크한다 | front/web(보장분석 화면) | `test/poc/coverage-analysis.old/` |
| test/poc/pdf-overlay/ (TASK-071, 2026-11-13) | **.old 후보** | PDF 위치 결정 입력용 PoC였다. 구현은 front/pdf(@bozone/pdf)로 옮겨 갔다. plan/tasks.md가 언급 | front/pdf | `test/poc/pdf-overlay.old/` |
| test/poc/rls-set-local/ (TASK-011, 2026-11-18) | **.old 후보** | 래퍼가 back/db `withTenant`로 구현됐다(D-025). RESULT.md는 decisions·tasks가 근거로 링크한다 | back/db/src(tenant.ts) | `test/poc/rls-set-local.old/`(링크 갱신, §4) |
| test/poc/audit-chain/ | **.old 후보** | 엔진 연결됨(back/api·jobs가 export 6개 사용) | back/api audit, shared/audit-chain | `test/poc/audit-chain.old/` |
| test/poc/claim-files/ | **.old 후보** | 엔진 연결됨(back/api 2개) | back/api claim-files 모듈 | `test/poc/claim-files.old/` |
| test/poc/consents/ | **.old 후보** | 엔진 연결됨(back/api·front/web 9개) | consents 모듈·화면 | `test/poc/consents.old/` |
| test/poc/policies/ | **.old 후보** | 엔진 연결됨(back/api 3개) | customer-records 모듈 | `test/poc/policies.old/` |
| test/poc/rbac/ | **.old 후보** | 엔진 연결됨(front/web·back/api 4개) | plugins/tenant `permit` | `test/poc/rbac.old/` |
| test/poc/claims-history/ | **.old 후보(추정)** | 엔진 `shared/claims`가 연결됐다(12개). 청구 목록 화면이 front/web에 있다. 다만 A05 엑셀·A08 일괄 전송 같은 화면 일부는 제품에 없을 수 있다(미확인) | front/web claims 화면 | `test/poc/claims-history.old/` |
| test/poc/webcrypto-key-persistence/ (2026-11-11) | 활성(대기) | 실기기 키 영속성 PoC다. roadmap M0 "실기기 PoC 우선순위"에 남아 있고, decisions·scope-draft·tasks가 링크한다. 대체가 없다 | — | — |
| test/poc/{binder, claim-prefill, consultations, hira-disclosure, insurer-portal, messaging, org-performance, retention, schedule, signing-links, silson-calc, usage-metering}/ | 활성 | incubating 엔진의 유일한 소비자다(REFACTOR_PLAN §4.5 "앱 import 금지, test/poc만"). R24가 각 폴더 README에 상태를 적는다 | — | — |

## 3. packages/shared/src: incubating 예정과 미사용 파일

모듈별로 export 이름을 앱(front/·back/)의 `import {…} from '@bozone/shared'`와 대조했다. "앱 사용"은 쓰인 export 수 / 전체 export 수다.

| 모듈 | 앱 사용 | 분류 | 비고 |
|---|---|---|---|
| binder | 0 / 27 | incubating 예정 | HTML·CSS 렌더 포함(REFACTOR_PLAN §4.5) |
| claim-prefill | 0 / 11 | incubating 예정 | — |
| consultations | 0 / 43 | incubating 예정 | — |
| hira-disclosure | 0 / 58 | incubating 예정 | 렌더 포함 |
| insurer-portal | 0 / 18 | incubating 예정 | — |
| messaging | 0 / 53 | incubating 예정 | — |
| performance | 0 / 33 | incubating 예정 | PoC 이름은 org-performance |
| retention | 0 / 12 | incubating 예정 | — |
| schedule | 0 / 41 | incubating 예정 | — |
| silson | 0 / 21 | incubating 예정 | PoC 이름은 silson-calc |
| usage | 0 / 23 | incubating 예정 | PoC 이름은 usage-metering |
| signing-links | **2 / 26** | incubating 예정(**주의**) | front/web `ClaimDetailPage.tsx`가 `SIGNING_LINK_STATUS_LABELS`·`type SigningLinkStatus`를 import한다. 엔진 함수(plan/open/revoke/verify)는 미사용이다. incubating으로 옮기면 앱 import 금지 규칙에 걸린다 → **라벨·타입을 contracts로 분리한 뒤 옮겨야 한다** (R20~R23 입력) |
| audit-chain, claim-files, claims, consents, coverage-analysis, customers, policies, rbac, templates, seed, crypto-ports, ports, fakes, codes.ts, roles.ts | ≥1 | 활성 | 앱이 사용(seed는 back/jobs, fakes는 back/api 테스트) |
| schemas.ts | 0 / 15(앱 직접) | 활성(contracts, 추정) | shared 내부(ports)가 import한다. ports는 back/api가 쓴다 → 간접 사용 |
| time/ | 0 / 3(앱 직접) | 활성(lib) | shared 내부 6개 모듈이 import한다 |

- **어디서도 import하지 않는 파일: 0개.** 상대 import를 해석해서, shared/src의 모든 파일이 다른 파일에서 import되는지 확인했다. 배럴 경유 포함이다.
- **한계(추정)**: 배럴 `export *`로만 노출되고 앱이 쓰지 않는 export는 "파일 단위 미사용"으로 잡히지 않는다. 위 표의 export 수 대조가 그 보완이다. 정규식으로 셌기 때문에 `export default`·재export 일부는 빠졌을 수 있다.

## 4. `.old`로 옮기면 깨지는 참조

| 후보 | 깨지는 참조 | 조치 |
|---|---|---|
| plan/roadmap.md | AGENTS.md:29(§2 planner 쓰기 영역)·:106(§7 상태표), .claude/agents/architect.md:10("로드맵 단일 파일"), plan/tasks.md(링크) | AGENTS·architect 정의 갱신(Master 영역) |
| plan/stack-proposal.md | SPECS.md(링크), AGENTS.md:38(§3 architect 산출 위치 `stack-proposal.md`), plan/decisions.md·schema.md(근거 링크) | SPECS·AGENTS 갱신. decisions·schema는 이력 링크라 `.old` 경로로 바꾸거나 그대로 둔다(링크만 깨짐) |
| design/tokens.draft.json | .prettierignore 주석("design/tokens.draft.json 과 바이트 동일"), plan/decisions.md(이력), review/scripts/verify_design_tokens.py(기록) | .prettierignore 주석만 고친다 |
| .github/pull_request_template.md | plan/tasks.md(이력) | 없음 |
| test/poc/claim-wizard | front/web/README.md:3, plan/progress.md, packages/shared/src/templates/README.md | README 2곳 링크 갱신 |
| test/poc/coverage-analysis | front/web/README.md:3, packages/shared/src/coverage-analysis/README.md | 링크 갱신 |
| test/poc/rls-set-local | plan/decisions.md(D-025 근거), plan/tasks.md | 이력 링크라 `.old` 경로로 고치거나 그대로 둔다 |
| test/poc/pdf-overlay | plan/tasks.md | 이력 |
| test/poc/{audit-chain, claim-files, consents, policies, rbac, claims-history} | 활성 문서에서 경로 언급 0건(grep) | 없음 |
| (공통) test/poc 하위 | **lint·vitest·typecheck·CI 설정에는 test/poc이 없다.** eslint `globalIgnores 'test/'`, prettier `test/`, vitest include에 없고 pnpm 워크스페이스 밖이다. 표식해도 검사 설정이 깨지지 않는다 | — |

## 5. 검사 제외에 필요한 설정 변경 (old-guard TASK 입력)

`.old` 표식이 **앞으로 워크스페이스 안에** 생길 때를 대비한 목록이다. 이번 후보 대부분(plan/·design/·.github/·test/poc/)은 이미 검사 밖에 있다.

| # | 위치 | 변경 | 이유 |
|---|---|---|---|
| 1 | **pnpm-workspace.yaml** | `- '!**/*.old'` 와 `- '!**/*.old/**'` 부정 패턴 추가(pnpm은 `!` 제외를 지원한다) | `front/*`·`back/*` glob이 `front/web.old/`를 워크스페이스 패키지로 잡으면 **`@bozone/web` 이름이 중복**돼 install이 실패한다 |
| 2 | **data/claim-templates 로더 2곳** | `back/api/src/server.ts:46`(devSeed가 **모든 하위 디렉터리**를 읽음)에 `.old` 디렉터리 제외 추가. `front/web/src/features/claims/templates.ts:4` glob `'*/v*.json'`은 `life.old/v1.json`과 **`v1.old.json`도 잡는다** → 음수 glob(`'!**/*.old/**'`, `'!**/*.old.*'`) 추가 | 지금 data/에 `.old`를 만들면 **개발 시드와 web 번들에 낡은 템플릿이 들어간다**. 이 두 곳을 고치기 전에는 data/에 `.old`를 두지 않는다 |
| 3 | vitest.config.mjs | `test.exclude`에 `'**/*.old/**'`, `'**/*.old.*'` 추가. vitest 기본 exclude(node_modules 등)와 합친다 | include가 `front/*/test/**`라 `front/x.old/test`도 잡힌다 |
| 4 | eslint.config.mjs | `globalIgnores`에 `'**/*.old/**'`, `'**/*.old.*'` | lint 대상에서 제외한다 |
| 5 | tooling/eslint/boundaries.mjs | 모든 AREAS에 `no-restricted-imports` 패턴 `regex: '(^|/)[^/]+\\.old(/|\\.|$)'`("`.old` 경로 import 금지") 추가. 테스트 1건 추가 | §9 "표식 경로를 import하는 활성 코드 금지"를 lint로 강제한다 |
| 6 | .prettierignore | `**/*.old/`, `*.old.*` | format:check 제외 |
| 7 | tsconfig.base.json 또는 각 패키지 tsconfig | `"exclude": ["**/*.old/**", "**/*.old.*"]`. 주의: 패키지 tsconfig가 자기 `exclude`를 지정하면 base 값을 덮어쓴다(TS 규칙). 지금 각 패키지는 `include`만 지정하므로 base에 두면 상속되는지 확인이 필요하다(추정) | typecheck 제외 |
| 8 | .githooks/pre-push + CI(ci.yml 새 step) | old-guard: `git diff --name-status <base>...HEAD`에서 `.old` 경로의 **A·M·D**(추가·수정·삭제)가 있으면 실패하고, **R(rename)만** 허용한다. 순수 rename 표식 커밋(Master)은 통과해야 하므로 `--find-renames`를 쓰고 R100이 아닌 R(내용 변경 동반)도 실패로 처리한다 | §9 "표식 경로가 수정되면 push 검사 실패" |
| 9 | tooling/seed-validate | 시드 JSON 경로 판정(`isSeedJsonPath`)이 `.old`를 제외하는지 확인한다(미확인, 추정) | data/ 검사 |
| 10 | csp-check | 영향 없음(빌드 산출물 대상) | — |

## 6. 미결 (Master·사용자 결정)

1. test/poc 하위 PoC 표식(10개 중 협업자 작성분)은 **작성자 동의**가 필요하다(AGENTS §6.2 협업자 영역).
2. plan/roadmap.md: `.old`로 하고 REFACTOR_PLAN·tasks로 대체할지, 오픈 후 새 로드맵을 쓸지 정해야 한다. AGENTS·architect 정의를 같이 고친다.
3. key-lifecycle.md(미추적 개인 메모)를 처리할지 정해야 한다.
4. `.github/pull_request_template.md`의 커밋 안 된 작업 트리 수정은 누가 했는지 확인이 필요하다.
5. SPECS.md:60(상태관리)이 D-041과 충돌한다. `.old` 대상은 아니지만 갱신 담당(architect·doc)을 정해야 한다.
