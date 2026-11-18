# TASK-011 결과 — RLS + 트랜잭션별 테넌트 컨텍스트

날짜 2026-11-18 · 실행 환경: PGlite 0.5.16(인메모리 Postgres 18.6, WASM) + drizzle-orm 0.45.4 · Node 22 · Android PRoot 태블릿

## 결론
schema §3-0 헬퍼와 §4 정책, §4-2 규칙(트랜잭션마다 `SET LOCAL`)은 동작한다. 단 **schema.md §4에 구멍 1건**(assistant_assignment 쓰기 무제한 → 보조가 스스로 배정해 다른 설계사 고객 열람)을 찾아 PoC에서 막았고, schema.md 보강을 제안한다(아래). 래퍼 `withTenant` + `assertAppRole`을 `packages/db`(TASK-010)에 옮겨 쓰되 아래 '이식 시 주의'를 따른다. 31개 테스트 통과, 의도적 결함 6종(아래) 모두 테스트가 잡아냄.

## done_when 대조
| 항목 | 결과 | 테스트 |
|---|---|---|
| A 컨텍스트에서 B 행 SELECT/UPDATE/DELETE 0행 | 통과(B 데이터 불변 확인) | `isolation.test.ts` |
| B로 INSERT, A 행을 B로 옮기는 UPDATE | **42501 오류**(조용한 0행 아님) | 〃 |
| 컨텍스트 미설정 동작 | SELECT 조용히 0행, INSERT 42501 | 〃 |
| 풀 연결 재사용 시 누수 없음 | 커밋 후·롤백 후 모두 다음 요청 0행, 설정값 `''` | `leak.test.ts` |
| (대조) 세션 `set_config(…, false)` | 다음 요청으로 **누수 재현**(3행 보임) → 금지 근거 | 〃 |
| owner_scope | planner 자기 고객만, assistant 배정분만·해제 후 0, admin 전체 | `owner-scope.test.ts` |
| assistant_assignment 쓰기(리뷰 I1) | assistant·planner INSERT 42501, 해제 되돌리기 UPDATE·DELETE 0행, admin만 배정 | `assignment-write.test.ts` |
| 특권 연결 거부(리뷰 M1) | 슈퍼유저·BYPASSRLS면 `assertAppRole` 거부, bz_app 통과 | `app-role.test.ts` |
| 래퍼 API 제안 | 아래 | `with-tenant.test.ts` |

## 래퍼 API 제안 (`packages/db`)
```ts
type TenantCtx = { tenantId: string; userId: string; role: 'owner'|'admin'|'planner'|'assistant' };
withTenant<T>(runner: Db | Tx, ctx: TenantCtx, fn: (tx: Tx) => Promise<T>): Promise<T>
assertAppRole(runner: Db | Tx): Promise<void>   // 풀 시작 시 1회, 슈퍼유저·BYPASSRLS면 거부
class TenantContextError extends Error {}
```
1. ctx 형식(UUID·역할 열거) 검사 실패 시 **트랜잭션을 열기 전에** `TenantContextError`.
2. 트랜잭션 안에서 `select set_config('app.tenant_id', $1, true), …` — `SET LOCAL x = $1`은 바인딩이 안 되므로 `set_config`로 주입을 막는다.
3. 시작 시 `current_setting('app.tenant_id', true)`가 비어 있지 않으면 거부: **중첩(테넌트 바꿔 끼우기)** 과 **세션 SET으로 오염된 풀 연결**을 함께 막는다.
4. `fn` 예외 → 롤백, 컨텍스트도 사라짐.
5. API 요청 경계(Fastify 훅)에서 한 번 호출하고, 하위 서비스는 `tx`만 받는다. 래퍼 밖 질의는 0행이므로 "데이터가 안 보인다" 버그는 래퍼 누락을 먼저 의심.

## PGlite ↔ 운영 PG17 차이
| 항목 | PGlite(PoC) | 운영 | 영향 |
|---|---|---|---|
| 버전 | PG 18.6 | PG 17(D-009) | RLS·set_config 의미는 동일. 18 전용 문법을 마이그레이션에 쓰지 말 것 |
| 연결 | 1개, 슈퍼유저 `postgres` | 풀, `bz_app` LOGIN | 테스트는 `SET LOCAL ROLE bz_app`(래퍼 `opts.dbRole`, 테스트 전용)로 흉내 + 매 테스트 `rolsuper/rolbypassrls=false` 확인. 운영 코드는 `dbRole`을 쓰지 않는다 |
| 슈퍼유저 | FORCE RLS도 우회(대조 테스트로 확인) | 앱 역할은 비슈퍼유저 | 마이그레이션 러너(bz_owner)로 앱 질의를 돌리면 RLS가 무력 — 금지 |
| 확장 | pgcrypto·citext·pg_trgm contrib 로드 | 같은 3종(DB2) | 없음 |

## 이식 시 주의 (최종 리뷰 반영)
- **특권 연결**: 접속 URL이 실수로 `bz_owner`·슈퍼유저를 가리키면 FORCE RLS까지 무시되어 모든 테넌트가 보인다. 풀 생성 직후 `assertAppRole`을 1회 호출해 기동을 실패시킨다.
- **`tx`를 넘긴 경우 컨텍스트 범위**: `withTenant(tx, …)`는 savepoint 안에서 `set_config(…, true)`를 하지만 이 값은 **바깥 트랜잭션 끝까지 남는다**(savepoint 해제로 사라지지 않음). 다른 테넌트로 바꾸려는 시도는 거부되므로 격리는 안전 측이지만, 운영 코드는 **요청 경계에서 `db`로 한 번만** 부르는 것을 규칙으로 한다.
- **오염된 풀 연결**: 세션 SET 누수가 있는 연결에서는 `TenantContextError`로 거부(안전 측)하지만, 그 연결을 풀에 그대로 돌려주면 이후 요청이 계속 실패한다. node-postgres에서는 이 오류 시 `client.release(true)`로 연결을 버린다.
- `opts.dbRole`·`sql.raw`는 PGlite 흉내 전용. 운영 래퍼에는 옮기지 않는다.

## schema.md §4 보강 제안 (architect·osqtr 판단 필요)
```sql
CREATE POLICY admin_write_ins ON app.assistant_assignment AS RESTRICTIVE FOR INSERT
  WITH CHECK (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_write_upd ON app.assistant_assignment AS RESTRICTIVE FOR UPDATE
  USING (app.current_role() IN ('owner','admin')) WITH CHECK (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_write_del ON app.assistant_assignment AS RESTRICTIVE FOR DELETE
  USING (app.current_role() IN ('owner','admin'));
```
명령별로 나눈 이유: `FOR ALL`로 걸면 SELECT도 막혀 owner_scope의 배정 조회(EXISTS)가 깨진다. 같은 원칙(테넌트 격리 외에 '누가 쓸 수 있나' 정책)이 membership·invitation 등 권한을 부여하는 테이블 전부에 필요하다(TASK-012).

## TASK-010·012로 넘길 규칙
- 정책은 반드시 `app.current_tenant()` 등 **NULLIF 헬퍼**로. `current_setting(…)::uuid` 직접 캐스트는 한 번 설정됐다 해제된 연결에서 `''`이 되어 **22P02 오류**로 터진다(본 PoC 착수 시 실제 재현).
- 테이블마다 ENABLE+FORCE RLS + `tenant_isolation`(USING·WITH CHECK 둘 다) + GRANT를 같은 마이그레이션에(§7 규칙 1). WITH CHECK가 없으면 B로 INSERT·이동이 통과한다(결함 M1으로 확인).
- SQLSTATE `42501`(RLS 위반)은 API에서 403/404로 매핑, 로그엔 테넌트 ID만.
- DB 통합 테스트 하니스(TASK-018)는 이 PoC의 `createTestDb`(PGlite) 방식으로 로컬 PG 없이 돌릴 수 있다.

## 결함 주입 확인(테스트가 실제로 잡는지)
| 주입 | 실패 테스트 수 |
|---|---|
| M1 tenant_isolation WITH CHECK 제거 | 3 |
| M2 owner_scope 제거 | 2 |
| M3 set_config is_local=false | 9 |
| M4 SET LOCAL ROLE 생략(슈퍼유저로 실행) | 9 |
| M5 기존 컨텍스트 거부 제거 | 2 |
| M6 tenantId UUID 검사 제거 | 2 |

## 실행
```
cd test/poc/rls-set-local && npm install && npm run check   # tsc + vitest (31 tests)
```
