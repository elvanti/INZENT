# TASK-012 M2 tenancy_auth Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** `0002_m2_tenancy_auth.sql` (12 tables + feature flags, FORCE RLS, policies, column GRANTs, `signup_solo`), `withUser`, extended invariants, isolation auto-test.
**Spec:** `docs/superpowers/specs/2026-11-18-m2-tenancy-auth-design.md` · **Tech:** as TASK-010.

## Global Constraints
- PGlite only. Policies always call `app.current_role()` schema-qualified (010 M-9).
- Writes on grant-conferring tables: RESTRICTIVE, per command, owner/admin only; owner role changes by owner only.
- Secret columns never SELECT-granted to bz_app: password_hash, secret_kms_enc, code_hash, token_hash.

## Review Focus
1. Admin promoting self/others to owner, or demoting the owner → denied. (Task 2)
2. Assistant/planner writing membership/assignment/invitation/feature flag → denied. (Task 2)
3. signup_solo called with a context already set → error, caller context untouched. (Task 2)
4. auth_session.active_tenant_id switched to a tenant the user is not a member of → denied. (Task 2)
5. New tenant table without seed in isolation test → test fails (not silently skipped). (Task 2)

### Task 1: §7 file-prefix rule, withUser, invariants 4–5
Files: `test/m0-m1.test.ts`, `src/tenant.ts`, `src/index.ts`, `test/invariants.ts`, `test/invariants.test.ts`, `test/tenant.test.ts`.
Produces: `withUser<D,T>(db: D, userId: string, fn): Promise<T>` (UUID check before tx; rejects if tenant or user context already set; sets only app.user_id).
Tests: §7 test = mX prefixes non-decreasing in §7 step order (m2 may repeat); withUser validation/ctx/no-leak; invariant contrasts: app table without RLS, object owned by non-bz_owner (only after M2 applies — test creates violating table).

### Task 2: M2 migration + tests
Files: `migrations/0002_m2_tenancy_auth.sql`, `src/schema/app.ts` (Drizzle defs for the 12 tables + tenant_feature_flag), `test/m2-tenancy.test.ts`, `test/isolation.test.ts`.
Tests: structure (each table ENABLE+FORCE; every tenant table has tenant_isolation); signup_solo creates user+solo tenant+active owner membership, bz_app can call it, duplicate email 23505, refuses inside existing context, leaves context empty; escalation matrix (Review Focus 1,2); secret columns not readable by bz_app (42501); auth tables self-only (other user's sessions invisible, active_tenant switch rule); operator sees all tenants but no app_user.password_hash and no auth tables; jobs sees tenant list; feature_enabled default/override; isolation auto-test over all tenant tables.
Finish: root gates, final review, PR (base feat/TASK-010-packages-db).
