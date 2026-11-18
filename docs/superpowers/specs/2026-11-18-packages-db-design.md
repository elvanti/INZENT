# TASK-010 `packages/db` 골격 — 설계

날짜 2026-11-18 · 브랜치 `feat/TASK-010-packages-db`(TASK-011 #26 위에 쌓음) · 사용자 승인: package.json·lockfile 수정 허용, PGlite로 010→012→036→013 연속 진행

## 의도
schema.md §3-0(M0)·§3-1(M1)을 실제 마이그레이션 SQL로 만들고, 이후 M2·M2a…가 같은 러너·하니스에 얹히게 한다. 검증은 인메모리 Postgres(PGlite, TASK-011 결정)로.

## 접근
| 안 | 판단 |
|---|---|
| **A. 손으로 쓴 SQL 마이그레이션 + 작은 러너(자체 구현) + Drizzle은 쿼리용 테이블 정의만** | **채택**. schema.md가 SQL로 쓰여 있고 DB3(역할·GRANT·RLS는 SQL 파일)·RLS·열 단위 GRANT·트리거를 drizzle-kit이 생성하지 못한다 |
| B. drizzle-kit generate/migrate | 기각. RLS·FORCE·열 GRANT·SECURITY DEFINER 함수를 표현 못 해 결국 수기 SQL이 섞이고, 생성물과 schema.md 대조가 어렵다 |
| C. 외부 러너(node-pg-migrate 등) | 기각. 드라이버 결합(pg 필수)으로 PGlite 하니스와 공유 불가, 의존성 증가 |

## 구성
- `packages/db/migrations/NNNN_<mX>_<name>.sql` — 번호 4자리 연속, 이름은 schema §7 순서 그대로(`0000_m0_base`, `0001_m1_key_infra`, 이후 `0002_m2_tenancy_auth_keys`, `0003_m2a_audit` …).
- `src/migrate.ts`
  - `SqlClient` 최소 인터페이스(`query(sql, params)`, `exec(sql)`, `transaction(fn)`) — PGlite가 그대로 맞고, 운영 드라이버(node-postgres)는 TASK-014에서 어댑터 1개로 붙인다.
  - `loadMigrations(dir)` — 파일명 형식·번호 연속 검사, sha256 체크섬.
  - `migrate(client, migrations)` — `public.schema_migrations(id, name, checksum, applied_at)`. 미적용분만 **파일당 트랜잭션 1개**로 적용(+기록). 적용분의 체크섬이 다르면 `MigrationError`(이미 적용된 파일 수정 금지 = 전진 수정만, §7). 트랜잭션 시작에 `pg_advisory_xact_lock`으로 동시 실행 직렬화. 반환: 이번에 적용한 id 목록.
- `src/schema/ref.ts` — Drizzle `pgSchema('ref')` 테이블 정의(M1). 이후 TASK가 `app.ts`·`audit.ts` 추가.
- `src/tenant.ts` — TASK-011 래퍼 이식: `withTenant(db, ctx, fn)`·`assertAppRole(db)`·`TenantContextError`. PoC의 `opts.dbRole`·`sql.raw`는 옮기지 않는다(RESULT '이식 시 주의').
- `test/harness.ts` — `freshDb()`(PGlite + pgcrypto·citext·pg_trgm, 전 마이그레이션 적용), `asRole(db, role, ctx?, fn)`(테스트 전용 `SET LOCAL ROLE`), 불변식 검사 `invariants(db)`:
  1. 앱 역할(bz_app·bz_crypto·bz_jobs·bz_operator)이 슈퍼유저·BYPASSRLS가 아님
  2. `tenant_id` 컬럼이 있는 테이블은 RLS ENABLE+FORCE(§7 규칙 3; TASK-018이 '매 마이그레이션 후'로 확장)
  3. `bz_app`은 `app.enc_blob` 타입 컬럼에 SELECT 권한이 없음(§4-1)
  각 불변식은 일부러 위반하는 테이블을 만들어 잡히는지 대조 테스트한다(M0·M1엔 대상 테이블이 적어 헛통과 방지).

## M0·M1 내용 (schema §3-0·§3-1 그대로, 차이만 기록)
- 역할 생성은 클러스터 전역이라 재실행·다중 DB 대비 `IF NOT EXISTS` 가드(DO 블록).
- `GRANT USAGE ON SCHEMA ref, app, audit`와 헬퍼 `EXECUTE`를 앱 역할에 부여(테이블 권한은 각 테이블 마이그레이션에서 열 단위로).
- `ref.*`는 테넌트 무관 마스터: bz_app·bz_jobs·bz_operator SELECT, 쓰기 없음. `ref.enc_field_type` 시드 7행(§3-1 주석 값)은 마스터 코드라 M1에 포함(§8 시드와 별개, 환경 무관).
- PG17 대상이므로 PG18 전용 문법 금지(PGlite는 18.6).

## done_when (tasks.md TASK-010) 대조 계획
빈 DB에 M0·M1 적용 / 재실행 시 변경 없음(적용 0건, 객체 수 동일) / 파일 이름·순서가 §7과 일치 / bz_app·bz_crypto·bz_jobs(·bz_operator) 분리·비특권 / bz_app이 암호문 SELECT 불가(불변식 3 + 위반 대조).

## 범위 밖
운영 CLI·node-postgres 어댑터(TASK-014·090), compose(TASK-003, Docker 불가), bz_owner 소유권 이전(로그인 마이그레이터 역할은 N34 배포 단계에서). 화면 없음.
