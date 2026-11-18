# TASK-011 RLS + `SET LOCAL` 트랜잭션 래퍼 PoC — 설계

날짜: 2026-11-18 · 브랜치 `feat/TASK-011-rls-set-local` · 위치 `test/poc/rls-set-local/`

## 의도
schema §4·§4-2의 테넌트 격리(RLS + 트랜잭션마다 `SET LOCAL`)를 실제 Postgres 엔진에서 실행 검증하고, 이후 TASK-010·012가 쓸 래퍼 API를 제안한다(`RESULT.md`).

## 환경 결정 (Q-P6)
- 이 기기(Android PRoot)는 `su`/`setpriv`/`initdb`가 ptrace 데드락으로 멈춰 로컬 PG를 띄울 수 없다(사용자 지시 2026-11-18: 로컬 PG 포기, 인메모리 DB로 전환).
- **채택: PGlite(인메모리 Postgres, WASM)** = Q-P6 (c) "임베디드 PG(테스트 전용)". 이유: 격리 검증 대상이 RLS·역할·`set_config`이고 SQLite에는 셋 다 없어 검증이 무의미하다. 운영 DB는 D-009대로 PG17 유지.
- 차이점(기록): PGlite 0.5.x는 PG 18.6, 연결 1개·슈퍼유저 1명. 운영은 `bz_app`으로 접속하지만 PoC는 트랜잭션 안에서 `SET LOCAL ROLE bz_app`으로 흉내 낸다. 슈퍼유저는 FORCE RLS도 우회하므로 테스트는 `current_user = 'bz_app'`과 `rolsuper/rolbypassrls = false`를 먼저 확인해 헛통과를 막는다.

## 접근
| 안 | 내용 | 판단 |
|---|---|---|
| **A. 트랜잭션 래퍼** | `withTenant(db, ctx, fn)`: Drizzle `db.transaction` 안에서 `set_config(k, v, true)`로 `app.tenant_id`·`user_id`·`role` 설정 후 `fn(tx)` | **채택**. §4-2 규칙 그대로, 커밋·롤백 시 자동 해제 |
| B. 세션 `SET` + 반납 시 `RESET` | 풀 체크아웃 훅에서 설정·해제 | 기각. 해제 누락·예외 경로에서 다음 사용자에게 누수(§4-2 금지). 테스트에서 누수를 재현해 근거로 남긴다 |
| C. 테넌트별 DB 역할·연결 | 역할 수 = 테넌트 수 | 기각. 역할 폭증, 풀 공유 불가 |

`SET LOCAL app.tenant_id = $1`은 파라미터 바인딩이 안 되므로 `select set_config($1, $2, true)`를 쓴다(SQL 주입 차단).

## 래퍼 계약
- 입력 `ctx = { tenantId: uuid, userId: uuid, role: 'owner'|'admin'|'planner'|'assistant' }`. DB 호출 전 형식 검증, 실패 시 예외(트랜잭션 시작 안 함).
- `fn`이 throw하면 롤백, 컨텍스트도 사라진다.
- 컨텍스트 밖(래퍼 미사용) 질의: `app.current_tenant()`가 NULL → SELECT 0행, INSERT는 WITH CHECK 위반 오류. "조용히 0행"이 정상 동작임을 RESULT에 명시.
- 래퍼 중첩 금지(다른 테넌트로 바꿔 끼우기 방지): 이미 컨텍스트가 설정된 트랜잭션에서 다시 부르면 예외.

## done_when (tasks.md TASK-011)
1. 테넌트 A 컨텍스트에서 B 행 SELECT/UPDATE/DELETE가 0행, B로 INSERT·A 행을 B로 옮기는 UPDATE는 오류.
2. 컨텍스트 미설정 시 동작 테스트(0행·INSERT 오류).
3. 같은 연결 재사용(풀 재사용과 동일 조건) 시 이전 트랜잭션 컨텍스트가 남지 않음(커밋·롤백 둘 다). 안 B의 세션 `SET`은 누수됨을 대조 테스트로 보임.
4. `owner_scope`(RESTRICTIVE) 정책 동작 1건: planner는 자기 고객만, assistant는 배정된 planner 고객만, admin은 테넌트 전체.
5. `RESULT.md`: 래퍼 API 제안, PGlite↔PG17 차이, 010·012로 넘길 규칙.

## 범위 밖
- `packages/db`·마이그레이션 러너(TASK-010), 실제 M2 테이블(TASK-012). PoC 테이블은 schema §3-0 헬퍼 + 축약 `customer`·`assistant_assignment`만.
- 화면 없음(검증 대상이 DB) → 렌더링 검증 해당 없음.

## 구현자 재량
- 파일 구성, 테스트 러너는 vitest(저장소 표준). PoC는 저장소 관례대로 workspace 밖 독립 npm 패키지.
