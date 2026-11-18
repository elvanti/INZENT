# TASK-010 packages/db Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** `@bozone/db` with SQL migrations M0·M1, a driver-agnostic migration runner, Drizzle `ref` schema, tenant wrapper, and a PGlite test harness with invariants.
**Architecture:** see spec. **Tech:** drizzle-orm 0.45.x, @electric-sql/pglite 0.5.x (dev), vitest (root), TS 6.0.3.
**Spec:** `docs/superpowers/specs/2026-11-18-packages-db-design.md`

## Global Constraints
- No local PostgreSQL / su / setpriv / initdb. PGlite only.
- Tests live in `packages/db/test/*.test.ts` (root vitest include). Slow device: per-file `testTimeout` 60s via `vi.setConfig` or test options.
- Exports prefixed/namespaced; `packages/shared` untouched.

## Review Focus
1. Migration file edited after apply → checksum error, nothing applied. (Task 1)
2. Gap or duplicate in numbering / bad filename → load error before touching DB. (Task 1)
3. Failure mid-file → that file fully rolled back, not recorded, earlier ones stay. (Task 1)
4. Role creation rerun on a cluster that already has roles → no error. (Task 2)
5. Invariant checks actually detect a violating table (not vacuous). (Task 3)

### Task 1: package + runner
Files: `packages/db/{package.json,tsconfig.json}`, `src/migrate.ts`, `src/index.ts`, `test/migrate.test.ts` (uses temp dirs with tiny SQL files).
Produces: `type SqlClient`, `type Migration = {id:string; name:string; sql:string; checksum:string}`, `loadMigrations(dir: string): Migration[]`, `migrate(client: SqlClient, migs: Migration[]): Promise<string[]>`, `class MigrationError`.
Tests: applies in order + records; rerun returns []; checksum change → MigrationError and no new rows; bad name/gap/dup → MigrationError from loadMigrations; failing 2nd file → 1st recorded, 2nd absent and its partial DDL rolled back.

### Task 2: M0·M1 SQL + Drizzle ref schema
Files: `migrations/0000_m0_base.sql`, `migrations/0001_m1_key_infra.sql`, `src/schema/ref.ts`, `test/harness.ts` (`freshDb()`), `test/m0-m1.test.ts`.
Tests: names == ['0000_m0_base','0001_m1_key_infra'] prefix of §7 list; fresh apply then rerun → []; schemas ref/app/audit exist; 5 roles exist, none super/bypassrls/createrole; current_tenant() NULL when unset and '' ; enc_blob domain rejects 48-byte and wrong magic, accepts valid 49-byte; enc_field_type has 7 codes; kms_one_active rejects 2nd active per purpose; drizzle select on ref.enc_field_type works as bz_app; bz_app cannot INSERT into ref tables; migrations rerun on DB where roles pre-exist (drop schema_migrations + schemas, keep roles) succeed.

### Task 3: tenant wrapper + invariants
Files: `src/tenant.ts`, `test/harness.ts` (+`asRole`, `invariants`), `test/tenant.test.ts`, `test/invariants.test.ts`.
Produces: `withTenant(db, ctx, fn)`, `assertAppRole(db)`, `TenantContextError`, `TenantCtx`, `TenantRole`.
Tests: port of PoC wrapper tests (validation before tx, ctx set, nested reject, leak none); invariants pass on fresh DB; each invariant fails on a deliberately bad table (tenant table without FORCE; enc_blob column granted SELECT to bz_app).

Finish: root lint/typecheck/test, final review, PR (base = feat/TASK-011-rls-set-local).
