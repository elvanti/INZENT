# PR #19 검수 — 권한 매트릭스 엔진(S02·E3) (feat/rbac, 7ae7673, 작성 elvanti)

- 검수일: 2026-11-18 / 검수: code-reviewer(독립 반박 검토, AGENTS.md §8)
- 기준: scope-draft S02(:83), extensibility E3(:55)·§8 R2, schema `membership`(:242-253)·`invitation`(role <> 'owner')·`support_access_grant`(:277-284)·`owner_scope`(:1060-1067), tasks TASK-016·TASK-033
- 작성자 자체 점검·CI 초록은 판정 근거로 쓰지 않았다.

## 판정: FAIL — 차단 1건(권한 상승 경로). 비차단 6건. 사용자 결정 2건.

## 1. 직접 실행한 검증

| 명령(PR worktree, Node 22.14.0) | 결과 |
|---|---|
| `npx vitest run --testTimeout=60000` (전체) | 15 files / 243 passed, 1 failed = `tooling/eslint/boundaries.test.mjs` CLI 케이스(**main에서도 같은 실패**, 로컬 환경 문제, PR 무관) |
| `npx vitest run packages/shared/test/rbac.test.ts` | 23 passed |
| `npx eslint packages/shared/src/rbac packages/shared/test` / `tsc --noEmit` | exit 0 / exit 0 |
| `gh pr view 19 --json mergeable` | MERGEABLE CLEAN(index.ts export 줄 충돌은 판정 제외) |
| PoC(`test/poc/rbac`) smoke | **미검증** |

## 2. 변이 테스트(6종, 3 검출 / 3 생존)

| # | 변이 | 결과 |
|---|---|---|
| M1 | `mfaFresh !== true` → `mfaFresh === false`(authorize.ts:28, undefined·truthy 값 허용) | **생존** |
| M2 | 대리 접속 직원 일치 검사 제거(support.ts:30) | 검출 |
| M3 | `support.tenant.read`의 `role === 'support'` 검사 제거(support.ts:42) | 검출 |
| M4 | `Object.hasOwn` → `in`(프로토타입 키) | 검출 |
| M5 | planner에 `member.manage` 추가(matrix.ts:28) | **생존** |
| M6 | 철회 경계 `r <= n` → `r < n`(support.ts:27) | **생존** |

## 3. 중점 항목 판정

| 항목 | 판정 | 근거 |
|---|---|---|
| 기본 거부 | 충족 | roleCan(authorize.ts:5-8)·authorizeRole(:21-29) 모두 모르는 역할·권한·프로토타입 키 거부, 표 동결(catalog.ts:14-17, matrix.ts:45·51) |
| MFA 게이트 | 충족(코드) / 테스트 약함 | `!== true`로 엄격. M1 생존 → `mfaFresh: undefined as any`·`'yes' as any` 거부 테스트 추가 |
| 권한 상승 경로 | **미충족(차단 B1)** | 아래 |
| 대리 접속 범위 | 충족(범위) / 감사 미포함 | 승인 중에도 `support.tenant.read` 하나만(support.ts:41-42), 테넌트·직원·기간·철회 확인. 감사 기록(`support_access` 액션, schema:976)은 엔진 밖 → TASK-016 조건 |
| 테넌트 경계 | 범위 밖(명시) | authorizeRole은 tenant를 받지 않음(authorize.ts:19 주석). 테넌트 격리는 RLS(`tenant_isolation`)·`owner_scope` 몫. 역할이 "현재 테넌트의 membership"에서 왔는지 보장은 호출자 책임 → TASK-016에서 고정 |
| R2 / 공개 API | 충족 / 추가만 | 내부 import 없음, `roles.ts` 무변경, export 1줄 추가. `src/time/kst.ts`는 index에 export하지 않음(내부용) |

## 4. 차단 이슈

**B1 [상] admin이 `member.manage`로 소유자 전용 조치를 우회할 수 있다** — matrix.ts:53은 admin에 `member.manage`(catalog.ts:37 "구성원 역할 변경·내보내기")를 준다. 엔진에는 "누가 어떤 역할을 누구에게 줄 수 있는가" 규칙이 없고 테스트도 없다. 그 결과:
1. admin이 owner의 역할을 바꾸거나 내보낸 뒤 자신을 owner로 바꾸면 `tenant.transfer_ownership`·`tenant.close`·`tenant.billing`(matrix.ts:7, "되돌릴 수 없거나 돈이 걸린 조치는 소유자만")을 얻는다. DB의 `membership_one_owner`(schema:253)는 활성 owner가 동시에 둘인 것만 막고 순차 변경은 막지 않는다. `invitation`의 `role <> 'owner'`는 초대 경로만 막는다.
2. admin이 자신을 planner로 바꾸면 PR이 보장한다고 적은 "admin은 민감 권한 없음"(matrix.ts:47-50, 테스트 rbac.test.ts:200)이 무력화된다(실제 복호화는 D-024 기기 래핑이 추가로 막지만, 인가 계층의 불변식은 깨진다).

개선안(둘 중 하나):
- (a) 순수 함수 `canChangeMemberRole({ actorRole, actorUserId, targetUserId, targetCurrentRole, nextRole })` 추가: owner 역할은 이 경로로 주거나 뺄 수 없음(`tenant.transfer_ownership`만), 자기 역할 변경 금지, admin은 planner/assistant만 부여·회수. 거부 테스트 포함.
- (b) 결정 전까지 admin에서 `member.manage`를 빼고 owner 전용으로 둔다.

## 5. 비차단 이슈

- N1 [중] 승인자 자기 승인 미검사 — support.ts:29는 `approvedBy`가 비어 있지 않은지만 본다. `approvedBy === staffUserId`(직원이 스스로 승인)를 거부하고, 승인자가 그 테넌트의 owner/admin인지는 TASK-016에서 DB로 확인해야 한다.
- N2 [중] 대리 접속 기간 상한 없음 — `expiresAt - startsAt` 상한(예: 24h)이 없어 수년짜리 승인도 유효. 정책값 + 테스트 권장.
- N3 [중] admin의 `key.loss_declare` — admin은 민감 권한이 없어 보호할 키가 없는데 "키 분실 선언(덮어쓰기)"을 가진다(TENANT_ALL에서 sensitive만 빼서 따라옴, catalog.ts:35 `sensitive=false`). 대상이 "본인 키"뿐인지, 다른 구성원 키도 되는지 정의가 없다. 본인 한정이면 admin에서 빼고, 타인 대상이면 별도 권한으로 분리.
- N4 [하] 테스트 공백 — M1·M5·M6 생존. planner 테스트(rbac.test.ts:72-78)는 `member.invite`만 보고 `member.manage`를 보지 않는다. 철회 시각 = now 경계 테스트 없음.
- N5 [하] 플랫폼·테넌트 역할이 한 표에 섞임 — matrix.ts:51. 지금은 이름이 안 겹치지만 authorizeRole이 `role` 출처(membership vs platform_staff)를 구분하지 않는다. 역할 문자열에 출처를 붙이거나 함수를 나누는 것을 TASK-016에서 검토.
- N6 [하] 시각 해석 사본 — `src/time/kst.ts`는 #17·#18과 같은 규칙. 이 PR이 공용 위치를 만들었으므로 #18 병합 시 이리로 합친다.

## 6. 사용자 결정 — [역할 구성 판단 필요]

**결정 1: admin의 성격**

| 선택지 | 내용 | 장단 |
|---|---|---|
| **A (추천)** | PR 제안대로 admin = 비민감 관리 전부(소유자 전용·민감 권한 제외) + **B1 역할 부여 규칙 추가** + `key.loss_declare` 제외 | schema `owner_scope` 주석("관리자는 비민감 열람, 복호화 불가")과 일치. 고객 담당은 planner |
| B | admin = owner − 소유자 전용(민감 권한 포함) | 조직 관리자가 직접 고객 업무 가능. owner_scope 주석·D-024 취지와 충돌, 공격면 확대 |
| C | MVP에서 admin 제외(owner/planner/assistant만) | 단순. 조직 테넌트(D-001a) 운영자 위임이 불가 |

**결정 2: 대리 접속 정책값** — 최대 기간(추천 24시간), 승인 가능 역할(추천 owner·admin), 자기 승인 금지(추천 금지). 엔진 기본값으로 둘지 결정 필요.

나머지 PR 제안(planner·assistant 구성, operator/support의 민감 권한 0, 민감 권한 MFA 필수)은 스펙과 맞아 동의.
