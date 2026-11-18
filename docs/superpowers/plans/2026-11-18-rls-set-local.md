# TASK-011 RLS + SET LOCAL Wrapper PoC Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prove tenant isolation (RLS + per-transaction `set_config(...,true)`) on a real Postgres engine (PGlite) and propose the `withTenant` wrapper API for TASK-010/012.

**Architecture:** Standalone npm package `test/poc/rls-set-local/` (outside pnpm workspace, like other PoCs). `src/schema.sql` = schema §3-0 helpers + reduced `app.customer`/`app.assistant_assignment` with §4 policies. `src/with-tenant.ts` = Drizzle transaction wrapper. `test/*.test.ts` run against a fresh in-memory PGlite per file.

**Tech Stack:** `@electric-sql/pglite` 0.5.x (+ pgcrypto/citext/pg_trgm contrib), `drizzle-orm` (`drizzle-orm/pglite`), vitest, TypeScript 6.0.3.

**Spec:** `docs/superpowers/specs/2026-11-18-rls-set-local-design.md`

## Global Constraints
- No local PostgreSQL, no `su`/`setpriv`/`initdb` (PRoot). DB = PGlite in-memory only.
- Context set only via `select set_config($1, $2, true)` inside a transaction — never session `SET`, never string-interpolated SQL.
- Policies use `app.current_tenant()` / `app.current_user_id()` / `app.current_role()` (NULLIF helpers, schema §3-0 verbatim).
- Every isolation test first asserts it runs as `bz_app` with `rolsuper=false, rolbypassrls=false` (no vacuous pass).
- Roles (schema §3-0): `bz_app NOLOGIN NOBYPASSRLS` in PoC (LOGIN irrelevant in PGlite).

## Review Focus
1. Wrapper called with malformed tenantId (`''`, `"x' or 1=1"`) → throws before any SQL; test in Task 2.
2. `fn` throws mid-transaction → context gone on next transaction on same connection; test in Task 3.
3. Nested `withTenant` inside an open context (tenant swap) → throws; test in Task 2.
4. UPDATE moving an A row to tenant B → WITH CHECK error, not silent; test in Task 3.
5. Superuser connection without `SET ROLE` → RLS bypassed; test in Task 3 documents it (expect B rows visible) so the guard rationale is pinned.

---

### Task 1: Package + schema fixture

**Files:**
- Create: `test/poc/rls-set-local/{package.json,tsconfig.json,vitest.config.mjs,.gitignore}`
- Create: `test/poc/rls-set-local/src/schema.sql`, `src/db.ts`
- Test: `test/poc/rls-set-local/test/schema.test.ts`

**Interfaces:**
- Produces: `createTestDb(): Promise<{ pg: PGlite; db: PgliteDatabase }>` (fresh DB with schema.sql applied and seed: tenants `TA=…0a`, `TB=…0b`; users `UA1`(planner A), `UA2`(planner A), `UASST`(assistant A, assigned to UA1), `UB1`; customers: A×2 owned UA1, A×1 owned UA2, B×1 owned UB1). Constants exported from `src/fixtures.ts`.

- [ ] Step 1: test `schema loads and roles are safe`: `select rolsuper, rolbypassrls from pg_roles where rolname='bz_app'` → `{false,false}`; `relforcerowsecurity` true for `app.customer`, `app.assistant_assignment`; superuser count of customers = 4.
- [ ] Step 2: run `npx vitest run` → FAIL (module missing).
- [ ] Step 3: write schema.sql (extensions, schemas, `bz_app` role, 3 helpers, tables with `tenant_id uuid not null`, ENABLE+FORCE RLS, `tenant_isolation` USING/WITH CHECK, `owner_scope` RESTRICTIVE per schema §4, `GRANT SELECT,INSERT,UPDATE,DELETE … TO bz_app`, `GRANT USAGE ON SCHEMA app`, `GRANT EXECUTE` on helpers) and db.ts.
- [ ] Step 4: run → PASS.

### Task 2: `withTenant` wrapper

**Files:** Create `src/with-tenant.ts`; Test `test/with-tenant.test.ts`

**Interfaces:**
- Produces:
  - `type TenantRole = 'owner'|'admin'|'planner'|'assistant'`
  - `type TenantCtx = { tenantId: string; userId: string; role: TenantRole }`
  - `withTenant<T>(db: PgliteDatabase, ctx: TenantCtx, fn: (tx) => Promise<T>, opts?: { dbRole?: 'bz_app' }): Promise<T>` — validates ctx (UUID regex, role enum) → throws `TenantContextError` before opening tx; in tx: if `opts.dbRole` run `SET LOCAL ROLE bz_app` (PGlite emulation only, fixed identifier whitelist); if `current_setting('app.tenant_id', true)` non-empty → throw `TenantContextError('nested')`; then three `set_config(k,v,true)`; then `fn(tx)`.
  - `class TenantContextError extends Error`

- [ ] Step 1: tests: invalid tenantId `''`/`"x' or 1=1"` and role `'root'` reject with TenantContextError and DB has run no tx (spy on `db.transaction` not called); inside fn `current_user='bz_app'` and `app.current_tenant()=TA`; nested call rejects with TenantContextError.
- [ ] Step 2: run → FAIL. Step 3: implement. Step 4: run → PASS.

### Task 3: Isolation, leak, owner_scope tests + RESULT.md

**Files:** Test `test/isolation.test.ts`, `test/leak.test.ts`, `test/owner-scope.test.ts`; Create `RESULT.md`, `README.md`

- [ ] isolation (ctx TA admin): SELECT of TB rows 0; UPDATE/DELETE where tenant_id=TB affectedRows 0 (and superuser recount shows B unchanged); INSERT with TB → error code `42501`; UPDATE A row set tenant_id=TB → `42501`. Unset ctx (only `SET LOCAL ROLE bz_app`): SELECT 0, INSERT `42501`. Superuser without role: sees 4 rows (documented bypass).
- [ ] leak: tx1 withTenant(TA) commit → next raw tx as bz_app sees 0 rows and `current_setting` = `''`; same after fn throws (rollback); contrast: session `select set_config('app.tenant_id', TA, false)` → next tx as bz_app still sees A rows (leak reproduced).
- [ ] owner_scope: planner UA1 sees exactly its 2; UA2 sees 1; assistant UASST sees UA1's 2; after `revoked_at` set → 0; admin sees 3.
- [ ] Run `npx vitest run` → all PASS; `npx tsc --noEmit` clean.
- [ ] RESULT.md: wrapper API proposal for `packages/db`, PGlite vs PG17 differences, rules for 010/012 (FORCE RLS, NULLIF helpers, `42501` mapping, no nesting, connect as bz_app in prod so no SET ROLE), test commands and results.
- [ ] Commit, push, PR.
