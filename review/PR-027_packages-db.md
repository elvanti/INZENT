# PR #27 검수 — feat(TASK-010) packages/db 러너·M0·M1·테넌트 래퍼·불변식

- 검수일: 2026-11-18 / 검수자: code-reviewer(독립 반박 검토)
- 대상: `feat/TASK-010-packages-db` head 8fd82e9, base=#26 브랜치 대비 diff만
- 기준: tasks.md TASK-010 done_when(L110), schema.md §3-0·§3-1·§7

## 판정: PASS (비차단 6)

done_when 대조
| 조건 | 판정 | 근거 |
|---|---|---|
| 빈 DB에 M0·M1 적용, 재실행 시 변경 없음 | 충족 | `m0-m1.test.ts` "재실행하면 적용 0건", 직접 실행 |
| 번호·이름이 §7 순서와 일치 | 충족 | #27 시점 0000_m0_base·0001_m1_key_infra |
| bz_app·bz_crypto·bz_jobs 분리 | 충족 | M0 역할 가드(`0000_m0_base.sql:12-43`) + 불변식(특권 속성·역할 구성원) |
| bz_app 암호문 SELECT 불가 쿼리 | 충족(현재 대상 0개) | `invariants.ts` encRead + 위반 대조 테이블 테스트로 검사기 자체 검증 |

## 확인한 지점
- 러너(`src/migrate.ts`): 파일명 정규식·번호 연속(48-61행 적용분 체크섬·누락 검사 → 아무것도 적용 안 함), 파일당 트랜잭션, `pg_advisory_xact_lock` 후 재확인 → 멱등·순서 OK. 중간 실패 시 해당 파일만 롤백 테스트 있음.
- M0 역할 가드: 기존 역할의 SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/LOGIN 불일치/타 역할 구성원 시 중단. 비밀번호 미포함.
- M1: ref 테이블 SELECT만 GRANT.
- drizzle-kit 대신 손 SQL + 자체 러너: RLS·FORCE·열 GRANT·DEFINER를 SQL 원천으로 두는 판단 타당.

## 비차단
1. `src/migrate.ts:56-61` 적용분 검증이 id+checksum만 비교. 같은 내용으로 파일명만 바꾸면(0001_a→0001_b) 통과하고 원장 name과 어긋난다. → name 비교 추가.
2. `src/migrate.ts:49-61` 원장 생성·체크섬 검증이 락 밖. 동시 첫 배포 경합(작성자도 TASK-014로 이관 기록). → 세션 advisory lock으로 전체를 감쌀 것.
3. 원장 `public.schema_migrations`이 마이그레이터 소유·public 스키마. bz_app 권한은 없으나(PG15+ 기본) 불변식에 "앱 역할이 원장에 권한 없음" 한 줄 추가 권고.
4. `src/tenant.ts` assertAppRole: `session_user` 미검사, bz_owner 구성원 여부 미검사(소유자면 `ALTER TABLE … DISABLE RLS` 가능). M0 가드가 막지만 런타임 가드도 같은 조건을 보길 권고.
5. done_when의 "암호문 SELECT 불가"는 M1 시점 대상 컬럼이 없어 실질 검사는 M3 이후. 대조 테스트로 헛통과는 막았으므로 수용.
6. pnpm-lock.yaml 공유 파일 수정: PR 본문상 사용자 승인. Master가 승인 사실을 확인할 것(미확인).

## 사용자 결정
- 없음(Q-P6는 PR-028 문서 공통 항목).

## 검증(실제 실행)
- worktree를 head 8fd82e9로 두고 `npx vitest run packages/db` → `Test Files 4 passed (4) / Tests 48 passed (48)`
- `npx tsc --noEmit -p packages/db/tsconfig.json` → 오류 없음
- `gh pr checks 27` → branch-name pass, verify pass
- 실제 PG17·node-postgres 풀: 미검증
