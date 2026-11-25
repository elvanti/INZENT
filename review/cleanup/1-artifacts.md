# 청소부 보고 1 — 에이전트 산출물 폴더 (plan·info·design·debug·code·review·test·refactor)

> 작성: 청소부(bozone-43), 2026-11-25. 읽기 전용 조사. 이 파일만 썼다.
> 기준: `refactor/old-candidates.md`(11-20)와 R12o(9beefe0)에서 이미 판정·이동한 항목은 제외. 그 뒤 새로 생기거나 상태가 바뀐 것만 올린다.
> 제외 구역(작업 트리 미커밋, coder 작업, key-lifecycle.md)은 보지 않았다. 최근 2일 안에 바뀐 경로는 "활발히 변경 중, 보류"로 표시했다.

## 0. 요약

- **삭제 권장 2건**: 무시된 PNG 69장·로그(로컬 3MB), `.old` PoC 안의 `node_modules`·`out`·`dist`(로컬 약 560MB, git 미추적)
- **.old 권장 3건**: `refactor/` 안의 완료된 1회성 조사 문서 3개
- **판단 필요 7건**: 낡은 참조 3건(문서 갱신), 이력 스크립트 1건, 상태가 낡은 progress.md 1건, 리팩터 문서 묶음 2건
- 11-20 보고서가 말한 `logs/` 빈 디렉터리는 **이미 없음**(해결됨). `pull_request_template`·`roadmap`·`stack-proposal`·`tokens.draft`는 R12o에서 `.old`로 이동 완료.

## 1. 삭제 권장

| # | 경로 | 근거 | 영향 |
|---|---|---|---|
| D1 | `test/web/2026-11-12_TASK-020/`·`2026-11-13_TASK-020b/`의 PNG 69장과 `*.log` 5개(`run.log`, `extra.log`, `recheck/recheck.log`, `recheck2/recheck2.log` 등) | PNG는 `.gitignore` 대상이라 git에 없다(AGENTS 상태 파일: "test/web PNG는 gitignore"). 합계 3.1MB, 로컬에만 있다. 보고서(`report.md`)는 추적 파일이고 PNG를 증거로 인용하지 않는다고 보이나 **본문 인용 여부는 미확인** | 로컬 디스크만. 보고서 이미지 링크가 있으면 깨짐(미확인) |
| D2 | `test/poc/claim-wizard.old/node_modules`(160MB), `test/poc/pdf-overlay.old/node_modules`(142MB)·`out/`(118MB)·`dist/`(2MB)·`fonts/*.ttf` 3개(무시됨) | 둘 다 `.old` 표식이라 참조 전용이다(ARCHITECTURE §9). 설치물·빌드 산출물은 재생성 가능하고 `.gitignore`가 막고 있어 git에는 없다. 합계 약 560MB | 로컬만. 다시 쓰려면 `npm ci`·`npm run fonts` 필요. 같은 이유로 Spotlight·에디터 검색에 잡힌다 |

두 건 모두 git 이력과 무관하다. 지우는 일은 Master나 사용자가 한다.

## 2. .old 권장 (refactor/ 안의 완료된 1회성 조사)

R10 경로 갱신·R02b 검토·R12o 이동이 끝난 뒤 다시 읽힐 일이 없는 문서다. 활성 문서의 언급이 0이고 이력 폴더의 언급만 있다. 셋 다 11-20 이후 수정이 없다.

| # | 경로 | 근거 | 대체 |
|---|---|---|---|
| O1 | `refactor/R10-paths.md`(23KB) | R10(front/·back/ 이동) 완료. 내용은 "옛 경로 → 새 경로" 대조표. 활성 언급 0, 이력 1(review/R10_review.md) | `ARCHITECTURE.md` §0 위치표, git 이력 |
| O2 | `refactor/R02b-A.md`(8KB)·`R02b-B.md`(9KB) | R02b 검토 입력/결과. 검수 보고서(`review/R02b-A_review.md`·`R02b-B_review.md`)가 있다. 활성 언급 0·2 | review/R02b-* |
| O3 | `refactor/inventory-back.md`·`inventory-front.md`·`inventory-shared-infra.md`(합 58KB) | 11-20 R-초기 현황 조사. 이후 구조가 R10에서 바뀌어 경로·수치가 낡았다. 활성 언급이 3·3·4로 남아 있다(주로 refactor 계획서에서의 링크, **링크 갱신 필요**) | `ARCHITECTURE.md`, `refactor/dedup-*.md` |

주의: O3은 "활성 언급 3~4"가 있어 .old로 옮기면 링크가 깨진다. 옮기는 경우 어느 문서가 링크하는지 먼저 확인해야 한다(미확인). 옮기지 않아도 큰 해는 없다.

## 3. 판단 필요

### J1. 옛 경로를 `.old` 표식 없이 가리키는 활성 문서 (R12o가 놓친 것으로 보임)

| 위치 | 내용 | 비고 |
|---|---|---|
| `plan/tasks.md:3` | "마일스톤·결정 대기 근거는 `plan/roadmap.md`" | 파일은 `plan/roadmap.old.md`가 됨. tasks.md는 11-24에도 수정되는 **활발히 변경 중, 보류** |
| `plan/extensibility.md:16` | "`plan/stack-proposal.md` §2-1(UI), §9(리포 구조)" | 활성 문서. 11-20 보고서가 §8 경계 그림 갱신을 권했던 문서(R12o 이후 상태 미확인) |
| `design/DESIGN_SPEC.md:3`, `:428` | `tokens.draft.json` 언급 | :428은 변경 이력 행이라 그대로 둬도 된다. :3은 "v0.3 요약" 문장 속 언급(미확인) |

### J2. `review/scripts/verify_design_tokens.py`가 깨졌다
- `:12`와 `:249`가 `design/tokens.draft.json`을 읽는다. R12o에서 `tokens.draft.old.json`으로 바뀌었고, 비교 상대 `packages/design-tokens/tokens.json`도 R10에서 `front/design-tokens/tokens.json`으로 옮겨졌다. 지금 실행하면 실패한다.
- 이력 증거 스크립트라 고칠 일이 없다는 11-20 판단이 있다. 그대로 둘지, 파일 머리에 "R10 전 기준" 한 줄을 달지 결정이 필요하다.

### J3. `plan/progress.md` 상태가 낡았다 (Master 영역)
- 갱신일이 헤더에 "11-21(다음 절)·11-18(나머지)"이고, 최근 로그는 11-24까지 있다.
- `:52` "피어 세션 쓰지 않음. 역할은 서브에이전트"는 AGENTS.md §1(11-20 지시: 살아 있는 피어 우선)과 **충돌**한다. AI가 이 파일을 가장 먼저 읽는 세션 재개 파일이라 잘못된 지침이 될 수 있다.
- `:10`·`:24` 등에 "Query·Zustand", "stack-proposal v0.6", "FN-061 이전" 등 낡은 서술이 남아 있다.
- 분량이 크지 않아(4.6KB) 통째 갱신이 가장 빠르다.

### J4. `refactor/screen-gap.md`(15KB, 11-22) — 활성 언급 0
- 어디서도 링크되지 않고 이력에서도 언급되지 않는다. 화면 공백 조사로 보이며 이후 FN-061·064 등으로 상태가 달라졌을 가능성이 크다. 계속 쓸지, 기능정의서(`docs/spec`)로 대체됐는지 확인이 필요하다.

### J5. `refactor/baseline.md`(38KB)·`plan-review.md`(17KB)·`schema-review.md`(31KB)·`idempotency-review.md`(26KB)·`account-lifecycle.md`(19KB)
- 11-20~22 조사·검토 결과이고 활성 언급은 있다(1~7). 그러나 결정(D-0xx)에 반영이 끝난 뒤 재참조되는지가 불확실하다.
- `baseline.md`는 기준 커밋 `8308899`의 수치 스냅샷이라 시간이 갈수록 낡는다. "결정에 반영 완료한 문서는 .old, 미반영만 활성"이라는 기준을 Master가 줄지 판단이 필요하다. 이번 보고에서는 분류하지 않았다.

### J6. `info/`의 오래된 조사 노트 (활성 언급 0)
| 파일 | 상태 |
|---|---|
| `info/2026-11-11_cookies-subdomains.md` | 활성 언급 0, 이력 0 |
| `info/2026-11-11_isolated-origin.md` | 활성 언급 0, 이력 0 |
| `info/2026-11-11_graphify.md` | 활성 언급 0, 이력 1. 도입 보류 결정 대상 |
- 날짜 붙은 조사 노트는 "기록"으로 두는 11-20 판단과 같은 부류다. 다만 `cookies-subdomains`·`isolated-origin`은 D-04x(격리 오리진) 결정 근거일 수 있어 **결정 문서가 링크하는지 확인 후** .old 여부를 정해야 한다. 이번에는 올리기만 한다.

### J7. `debug/2026-11-11_pdf-lib-fontkit-subset.md`·`2026-11-13_coverage-merge-check.md`(활성 언급 0)
- `pdf-overlay`·`coverage-analysis` PoC가 R12o에서 `.old`가 됐다. 이 두 문서가 인용하는 경로(`test/poc/pdf-overlay/…`, `…/claim-wizard`)는 이제 존재하지 않는다(`.old/`로 바뀜). 기록 문서라 고치지 않고 그대로 두는 것이 관례다. 확인만 요청한다.

## 4. 이미 처리됐거나 올리지 않은 것
- `logs/` 빈 디렉터리: 이미 없음.
- `docs/superpowers/` 28개 문서: 협업자 설계·계획서, 11-20에 기록으로 판정됨. 활성 언급 중 일부가 `test/poc/<이름>`(이제 `.old`)를 가리키나 이력 문서라 올리지 않는다.
- `code/` 40개 이상, `review/` 80개 이상: 기록으로 판정됨. 11-20 이후 신규(D053-*, R39~R66, FN-*)는 모두 정상 이력이라 올리지 않는다. `review/`에는 R38·R64 같은 번호가 REFACTOR_PLAN에서 예고만 되고 아직 파일이 없다(계획된 산출물이라 정상).
- 최근 2일 변경으로 **보류**: `plan/decisions.md`, `plan/tasks.md`, `plan/log/2026-11-22·24`, `code/D053-*`·`FN-058-screen`, `review/D053-*`·`FN-0*`, `docs/api/*`, `docs/erd/*`, `docs/spec/*`.

## 5. 재현용 명령
```sh
git log -1 --format=%cs -- <경로>                       # 마지막 커밋일
grep -lF "<파일명>" $(git ls-files -co --exclude-standard | grep -vE '^(review|code|plan/log)/|\.old')  # 활성 언급
git status --short --ignored <폴더> | grep '^!!'        # 무시된 잔여물
du -sk <경로>
grep -nE 'plan/roadmap\.md|stack-proposal\.md|tokens\.draft\.json|pull_request_template\.md' <활성 md>
```

## 6. 한계
- 활성 언급은 파일명 문자열 일치 기준이라 우연한 일치·누락이 있을 수 있다(추정치).
- `test/web` PNG를 `report.md`가 직접 링크하는지는 확인하지 않았다(D1).
- `refactor/` 문서가 어느 결정에 이미 반영됐는지는 읽지 않았다(J5). 요청이 있으면 대조한다.

---

## 7. 추가 판정 (Master 요청: J4~J6)

판정 기준: ① 결론이 결정(D)·기능정의서·커밋에 반영됐는가 ② 지금도 근거로 링크되는가. 링크는 활성 문서·코드 주석 기준이다.

| 파일 | ① 반영 | ② 링크 | 판정 |
|---|---|---|---|
| `refactor/screen-gap.md` (J4) | **미반영.** 기능정의서 v1.5에 "내 정보 수정·비밀번호 변경·조직 탈퇴·소유권 이전·전체 로그아웃" 행이 없다. 현재 라우트(`routes.tsx`)에도 없다. 11-22 이후 FN-061·064가 일부(청구 쪽)를 메웠으나 문서는 갱신되지 않았다 | 활성 0 | **판단 필요** — 필요 화면 목록이 다른 곳에 없는 유일한 문서라 .old로 보내면 근거가 사라진다. 기능정의서에 옮기거나 현행화하기 전까지 유지 권장 |
| `refactor/account-lifecycle.md` (J5) | 부분. 기능정의서 v1.4·1.5 FN-014 비고가 커밋 fdfc287로 인용한다. 탈퇴·수정 규정은 결정(D)에 **없다**(grep 0). 결정 질문 10개 미결, N41 법률 대기 | screen-gap.md가 링크 | **판단 필요**(유지 권장) — 미결 질문의 원천 |
| `refactor/baseline.md` | 반영 불필요(수치 스냅샷). 단 §4 tx 표가 규칙의 근거 | ARCHITECTURE.md:67, REFACTOR_PLAN.md:267, plan/tasks.md R02, `back/api/test/characterize/*.test.ts` 주석 | **유지(근거)** — §4 tx 표는 규약이 직접 지정한다. §1 검사 수치는 낡았으니 .old 분리는 불가(절 단위라) |
| `refactor/plan-review.md` | 반영 완료. REFACTOR_PLAN v0.2에 반영(REFACTOR_PLAN:9, PROCESS §5.1) | 코드 주석 3곳이 H3·H4로 인용: `back/api/src/config.ts:93`, `back/api/test/trust-proxy.test.ts:1`, `tooling/eslint/boundaries.test.mjs:4`. PLAN·PROCESS도 링크 | **유지(근거)** — .old로 옮기면 코드 주석 링크가 끊긴다. 옮기려면 주석 3곳을 같이 고쳐야 한다 |
| `refactor/schema-review.md` | 반영 완료. D-049(D1~D8 확정) | REFACTOR_PLAN, `tooling/erd/generate.mjs`, plan/schema.md, decisions, docs/erd/README | **유지(근거)** |
| `refactor/idempotency-review.md` | 반영 완료. 커밋 93cd9dc(R17, 0019 부분 UNIQUE), 61d7c3e(테스트) | `docs/api/README.md:82`, `back/api/test/idempotency/*.test.ts` 5개, review/R17-0018_review.md | **유지(근거)** |
| `info/2026-11-11_cookies-subdomains.md` | 반영 완료. 11-11 동기화에서 stack-proposal v0.6 §7-1a로 반영(decisions:16). 단 그 문서는 이제 `.old`다. 후속 실기기 PoC TASK-103b는 대기 | `plan/stack-proposal.old.md`만. tasks.md:65는 `info/2026-11-xx_cookie-subdomain.md`라는 **존재하지 않는 이름**으로 가리킨다 | **유지(근거)** — 103b 입력. tasks.md의 링크명 불일치는 Master가 정정 |
| `info/2026-11-11_isolated-origin.md` | 반영 완료. scope-draft v0.7 "격리 오리진 MVP 보류"(decisions:16). 후속 TASK-102b 대기 | 활성 0. tasks.md:63이 `info/2026-11-xx_vault-origin.md`(없는 이름)로 가리킨다 | **유지(근거)** — 102b 입력. 링크명 정정 필요 |
| `info/2026-11-11_graphify.md` | **미결.** "graphify 도입 시점"이 progress.md '미결'에 남아 있다. 도입 결정 없음 | progress.md, plan/log/2026-11-11 | **판단 필요** — 도입 안 하기로 하면 .old, 하면 유지 |

요약: .old 권장 0건, 유지(근거) 6건, 판단 필요 3건(screen-gap·account-lifecycle·graphify). 1번 보고의 J5에서 "분류하지 않음"으로 둔 5개 문서 중 4개는 코드 주석·규약이 직접 인용해 이동하면 링크가 깨진다. 기준은 "결정에 반영 완료"가 아니라 **"코드·규약이 인용하는가"**가 맞다.

---

# 청소부 보고 2 — 루트 잔여 파일·링크되지 않은 md

> 제외: `key-lifecycle.md`, `docs/architecture/`, 작업 트리 미커밋 경로, `.claude/`(읽기만).

## 8. 요약
- 삭제 권장 0 / .old 권장 0 / 판단 필요 2(R2·R3), 유지 1(R1). 루트는 정돈돼 있다.
- 루트 md 5개(README·SPECS·ARCHITECTURE·REFACTOR_PLAN·REFACTOR_PROCESS)는 모두 활성 문서에서 링크된다(링크 58·29·52·18·3).
- 루트에 임시·백업·로그·`.DS_Store` 파일은 없다. `logs/`·`apps/` 같은 옛 디렉터리도 없다.

## 9. 판단 필요
| # | 대상 | 내용 |
|---|---|---|
| R1 | `data/insurers/` | **정정: 활성 참조가 있다.** `REFACTOR_PLAN.md`와 `tooling/seed-validate/README.md`가 경로를 언급한다(.old PoC도 사용). 문제 없음 → **유지**. 코드 로더 사용 여부는 3번 영역에서 확인한다 |
| R2 | `.gitignore`의 낡은 항목 | `.expo/`(Expo 앱 없음), `build/`, `coverage/`, `data/claim-forms/**/*.pdf`(폴더 없음), `*.pem`·`*.key`는 유지 가치. 해가 없고 방어적 항목이라 **삭제 권장이 아님**, 확인만 요청 |
| R3 | `REFACTOR_PROCESS.md` | 리팩터 과정 기록. 링크 3개뿐이고 11-20 이후 수정 없음. R-단계가 끝나면 .old 또는 기록으로 둘지 정해야 한다(활성 진행 중이므로 지금은 유지) |

## 10. 링크되지 않은 md (활성 파일 중 언급 0~1)
- `.claude/agents/*.md` 9개: 에이전트 자동 탐색 파일이라 링크가 없는 것이 정상.
- `docs/api/{files,me,public-sign,system,customers,tenant}.md`: README 색인에서 모두 링크되고, 미링크 파일은 없다(전수 확인).
- `docs/spec/*_v1.2~v1.5.md`: 버전별 기능정의서. 최신 v1.5만 활성이고 v1.1~1.4(md·xlsx 8개)는 **이전 버전**이다. 새 버전이 나올 때마다 쌓인다. 이력은 git에 있으므로 이전 버전 보관 여부는 Master·사용자 결정(최근 2일 변경 파일이 포함돼 보류).
- `test/web/2026-11-12_TASK-020/report.md`: 날짜 기록 문서(기록).
- 그 밖의 md는 모두 1개 이상의 활성 링크가 있다.

## 11. 한계
- 링크 판정은 파일명 문자열 일치다. R1은 코드가 상대 경로를 조합해 읽는지 아직 보지 않았다.
- `docs/architecture/`(미커밋)·`key-lifecycle.md`는 지시대로 보지 않았다.
