# R03a 검수 — #17 B1(미래 시각 동의)·#19 B1(역할 변경 규칙) 수정

- 일자: 2026-11-20 / 검수: code-reviewer(독립 판정) / 대상: 커밋 전 작업 트리 diff
- 기준: review/PR-017_consents.md B1, review/PR-019_rbac.md B1, plan/decisions.md D-030 2, packages/db/migrations/0002_m2_tenancy_auth.sql:246-289

## 판정: PASS (차단 0, 비차단 4)

## 1. 차단 항목 해소
- #17 B1: 해소. `status.ts:86-88`에서 후보 중 `grantedAt > now`인 기록이 하나라도 있으면 그 기록이 판정 대상이 되고, `:98-104`에서 `invalid`(`granted_in_future`)가 된다. 리뷰 개선안 첫째 안과 같다. 미래 거부가 과거 유효를 가리는 문제도 "invalid로 막기"로 처리했다(유효로 통과시키지 않는다). 동의 요건상 유효하지 않은 동의를 유효로 보지 않는 쪽이고, 기존 "날짜가 깨진 기록은 막는다"와 방향이 같다. `checkClaimConsents`도 막힌다(테스트 확인).
- 정상 사용자 부당 차단: 쓰기 경로(consents/routes.ts:174·185)는 `grantedAt`을 API의 `now()`로 넣고, 판정(:136)도 같은 `now()`를 쓴다. 단일 인스턴스에서는 미래 기록이 생기지 않는다. 다중 인스턴스 사이 시계 오차가 있으면 방금 만든 기록이 오차 시간(보통 ms~수 초) 동안 invalid로 보일 수 있다. 일시적이고 막는 쪽이라 비차단(N1).
- #19 B1: 해소. 리뷰 개선안 (a)의 시그니처 그대로 `canChangeMemberRole`을 추가했고, API 사전 검사와 화면이 같은 함수를 쓴다. 실제 권한 상승은 이미 DB 트리거가 막고 있었다(coder 메모와 일치, 트리거 원문 확인).

## 2. canChangeMemberRole vs D-030·DB 트리거
| 경우 | shared | DB 트리거 | 차이 |
|---|---|---|---|
| owner 부여·회수 | 거부 owner_transfer_only | 42501 (:268-270) | 같음 |
| 자기 역할 변경 | 거부 self_change | 42501 (:271-273) | 같음(검사 순서만 다름: shared는 self 먼저 → 문구 차이) |
| admin이 planner/assistant 밖을 다룸 | 거부 admin_scope | 42501 (:275-277) | 같음 |
| 마지막 활성 owner 강등 | owner 대상 전부 거부로 포함 | 42501 (:279-284) | shared가 더 넓게 막음(이 경로에서는 의도대로) |
| 역할 그대로(no-op), 대상이 자기/owner | 거부 | 허용(`IS DISTINCT` 아님) | shared가 더 엄격. 이전 API도 self no-op은 403이었음. 회귀 아님 |
| member.manage 없는 actor | not_permitted | 트리거 밖(RLS·permit) | API는 permit()에서 먼저 403 |
- 화면(OrganizationPage.tsx:44-56)과 API(routes.ts:194-201)가 같은 함수를 쓴다. 화면 선택지는 ROLES(owner 제외)를 함수로 거른 결과다.

## 3. tenants PATCH
- 트랜잭션: 조회·사전 검사·UPDATE·감사가 한 `deps.db.tenant` 트랜잭션 안이다. HttpError는 롤백 후 catch에서 pgCode가 없어 그대로 다시 던져진다(확인). 조회와 UPDATE 사이 TOCTOU는 트리거가 최종으로 막는다.
- 테넌트 격리: 조회는 RLS 컨텍스트와 `tenant_id = t.tenantId`로 한정된다. 다른 조직 사용자는 `cur` 없음 → 0 → 404. 순서: permit(403, 대상과 무관) → 존재(404) → 규칙(403). 다른 테넌트의 존재 여부는 드러나지 않는다. 같은 테넌트 대상의 역할이 사유 문구로 드러나지만, member.manage 보유자는 이미 구성원 목록(역할 포함)을 볼 수 있어 새 노출은 없다.
- 오류 코드: 상태 403과 code `forbidden`은 그대로이고 message만 사유별로 바뀌었다. OpenAPI 스키마 변경 없음(openapi.test 통과, 스냅샷 파일 미변경). 의도된 변경이다.

## 4. 재현 테스트
- 경계: `grantedAt == now` valid, 미래 단독, 미래+과거 혼합, 청구 가능 판정, 실 DB(PGlite) 30일 미래. RBAC: owner 범위, admin 범위 4방향, owner 대상·owner 부여, 자기(owner·admin), 권한 없는 역할, 모르는 역할. API: 사유 문구 4종. 화면: admin·owner 관점 선택지.
- "수정 전 실패(shared 8·api 2)"는 coder 보고다. 이번 검수에서 원복 재실행은 하지 않았다(git 쓰기 금지). 미검증.
- 빈틈: 시계 오차 시나리오 테스트 없음. API에서 admin→admin 대상(admin_scope) 직접 케이스 없음(shared에는 있음). web 신규 테스트는 원본 코드에서도 통과한다고 coder가 밝혔다. 회귀 방지용으로는 유효하다.

## 발견
| 심각도 | 파일:줄 | 문제 | 제안 |
|---|---|---|---|
| 중(비차단) | packages/shared/src/consents/status.ts:86-88, apps/api/src/modules/consents/routes.ts:219 | 미래 기록이 하나 생기면 그 날짜까지 해당 동의 종류가 계속 invalid다. 새 동의를 받아도 풀리지 않는다. 철회는 CHECK `revoked_at >= granted_at`(0005:138) 위반으로 400이 된다. 화면 문구 "기록을 확인해 주세요"에 해당하는 사용자 조치 경로가 없다. API로는 이런 기록이 생기지 않으므로(마이그레이션·직접 DB만) 지금은 비차단 | 운영자 정정 절차(또는 TASK)를 미결로 등록. 문구를 "관리자에게 문의"로 바꾸는 것도 검토 |
| 하(비차단) | status.ts:87 | 다중 인스턴스 시계 오차로 갓 기록한 동의가 잠깐 invalid로 보일 수 있다 | 허용 오차를 두지 말고(법적 판정 완화 방지) NTP 운영 전제를 infra 문서에 남긴다. 필요하면 granted_at을 DB `now()` 하나로 통일 |
| 하(비차단) | apps/web/src/pages/OrganizationPage.tsx:51 | `me ?? ''`: 세션 id가 늦게 오면 자기 행이 잠깐 편집 가능하게 보인다(API·DB가 막음, 기존과 같음) | `me`가 없으면 편집 불가로 처리 |
| 하(비차단) | packages/shared/package.json | `test` 스크립트가 없어 `pnpm --filter @bozone/shared test`가 아무것도 실행하지 않는다. packages/shared/CLAUDE.md의 필수 검사가 공회전한다 | Master 판단으로 스크립트 추가 |

## 실행한 명령과 결과
- `pnpm lint`: exit 0 / `pnpm typecheck`: exit 0 / `pnpm format:check`: exit 0
- `npx vitest run packages/shared apps/api`: 47 files, 685 passed, 실패 0 (api 전체 스위트 포함, openapi 스냅샷 포함)
- `npx vitest run apps/web/test/organization.test.tsx`: 4 passed
- 미실행: 수정 전 원복 재현, web 전체 스위트
