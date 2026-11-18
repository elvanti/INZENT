# PR #26 검수 — feat(TASK-011) RLS + SET LOCAL 테넌트 래퍼 PoC

- 검수일: 2026-11-18 / 검수자: code-reviewer(독립 반박 검토, AGENTS §8)
- 대상: `feat/TASK-011-rls-set-local` (base=main), head b3a9e07
- 기준: plan/tasks.md TASK-011 done_when(L86), schema.md §3-0·§4·§4-2

## 판정: PASS (비차단 권고 4)

done_when 대조
| 조건 | 판정 | 근거 |
|---|---|---|
| A 컨텍스트에서 B 행 SELECT/UPDATE/DELETE 0행 | 충족 | `test/isolation.test.ts`, 직접 실행 통과 |
| 컨텍스트 미설정 시 동작 명시 | 충족 | SELECT 0행·INSERT 42501 (`isolation.test.ts`), RESULT.md |
| 풀 연결 재사용 시 누수 없음 | 충족(조건부) | `leak.test.ts` 커밋·롤백 후. 단 PGlite 단일 연결로 '같은 연결 순차 재사용'을 흉내 낸 것이며 실제 풀(node-postgres)은 미검증 |
| 래퍼 API 제안서 | 충족 | `RESULT.md` |

## 확인한 보안 지점
- `src/with-tenant.ts`: `set_config(…, true)` 파라미터 바인딩, `SET ROLE`은 허용 목록 `sql.raw` 고정 식별자만 → 주입 경로 없음. ctx UUID·role 검증이 트랜잭션 전에 일어남.
- `src/schema.sql` owner_scope(RESTRICTIVE)는 WITH CHECK 생략 시 USING이 쓰기 검사로 쓰여 planner가 남의 owner_user_id로 INSERT 불가.
- assistant_assignment 쓰기 RESTRICTIVE(INSERT/UPDATE/DELETE 분리)는 SELECT에 걸리지 않아 owner_scope의 EXISTS를 깨지 않음.

## 변이 검사(검수자 직접)
| 변이 | 결과 |
|---|---|
| P1 assistant_assignment `admin_write_upd` 삭제 | 2 FAIL (잡힘) |
| P2 `admin_write_del` 삭제 | 1 FAIL (잡힘) |
| P3 owner_scope `AND a.revoked_at IS NULL` 삭제 | 2 FAIL (잡힘) |

## 비차단
1. `src/with-tenant.ts` 기존 컨텍스트 검사가 `app.tenant_id`만 본다. 세션 SET된 `app.user_id`·`app.role`은 tx 안에선 덮이지만 오염 연결이 풀에 남는다. → #27/#28에서 user_id까지 확장됨(role은 여전히 미검사, PR-028 N1).
2. `assertAppRole`은 `current_user`만 본다. `session_user`가 슈퍼유저이고 `SET ROLE bz_app`인 연결이면 `RESET ROLE`로 복귀 가능. → `session_user`도 검사(#27이 TASK-014로 이관 기록).
3. PGlite는 PG 18.6, 운영은 PG17(D-009). 정책·`set_config` 의미는 동일하다고 보지만 실기 미검증.
4. PoC는 루트 워크스페이스 밖 독립 npm 패키지(자체 lockfile)라 루트 CI가 이 테스트를 돌리지 않을 수 있다(미확인). PoC 성격상 허용.

## 사용자 결정
- Q-P6: 아래 PR-028 문서의 "사용자 결정" 참조(공통).
- schema §4 보강(assistant_assignment 쓰기 owner/admin 한정): 채택 권고. architect가 schema.md §4에 반영(권한 부여 테이블 공통 원칙으로).

## 검증(실제 실행)
- `cd test/poc/rls-set-local && npm ci && npm run check` → `Test Files 7 passed (7) / Tests 31 passed (31)`
- 변이 P1~P3: 위 표(각 실행 후 원복)
- `gh pr checks 26` → branch-name pass, verify pass
