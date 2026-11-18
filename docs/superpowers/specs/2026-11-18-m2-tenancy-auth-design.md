# TASK-012 M2 tenancy_auth — 설계

날짜 2026-11-18 · 브랜치 `feat/TASK-012-m2-tenancy-auth`(TASK-010 위에 쌓음) · 검증 PGlite

## 의도
schema §3-2 중 테넌트·계정 테이블을 마이그레이션으로 만들고, 테이블마다 **FORCE RLS + 정책 + 열 단위 GRANT**를 같은 파일에 둔다(§7 규칙 1). 010의 `withTenant`로 격리를 검증하고, 개인 가입 시 1인 조직 테넌트 생성(D-001a)을 DB 함수로 제공한다.

## 범위
- 012: tenant, app_user, membership, assistant_assignment, invitation, platform_staff, support_access_grant, auth_session, password_reset_token, user_totp, mfa_recovery_code, ref.feature_flag, app.tenant_feature_flag, app.feature_enabled().
- 036으로: key_generation, device_key, device_enrollment, data_key, data_key_wrap, enc_dek_id(), refresh_token, sensitive_reentry, auth_session.device_key_id FK.
- 보류: webauthn_credential(schema 주석 "후속 단계에 생성해도 됨", 로그인 패스키는 후속 단계).

## 마이그레이션 파일 (Ruling)
§7의 M2 하나를 두 TASK가 나눠 만들므로 파일을 `0002_m2_tenancy_auth.sql`(012)·`0003_m2_keys.sql`(036)·`0004_m2a_audit.sql`(013)로 나눈다. 010의 §7 대조 테스트는 "파일 접두(mX)가 §7 순서를 거스르지 않음"으로 바꾼다. 이유: 이미 PR로 올린 파일을 다음 TASK가 고치면 체크섬 규칙(전진 수정만)과 충돌.

## 컨텍스트 모델
| 단계 | 설정 GUC | 접근 방법 |
|---|---|---|
| 로그인 전(가입·로그인·재설정·초대 수락) | 없음 | **SECURITY DEFINER 함수**만(012는 가입 `app.signup_solo`. 로그인·재설정·refresh 함수는 TASK-015) |
| 로그인 후, 테넌트 선택 전 | `app.user_id` | 본인 행(app_user·membership·auth_session…) |
| 테넌트 작업 | `app.tenant_id`·`user_id`·`role` | `tenant_isolation` + 역할별 쓰기 정책 |
`withTenant`는 tenant 필수라 '테넌트 선택 전' 단계용 `withUser(db, userId, fn)`를 010 래퍼 옆에 추가한다(같은 검증·누수 규칙).

## 정책 원칙
1. `tenant_id` 보유 테이블: `tenant_isolation`(USING·WITH CHECK).
2. 권한을 부여하는 테이블(membership·assistant_assignment·invitation·support_access_grant·tenant_feature_flag)의 쓰기는 **owner/admin만**(TASK-011 I1). 쓰기 정책은 RESTRICTIVE + 명령별(SELECT엔 안 걸리게).
3. owner 역할 부여·회수는 owner만(admin이 스스로 owner가 되는 승격 차단).
4. 본인 테이블: `user_id = app.current_user_id()`.
5. `bz_operator`: tenant 전체 SELECT(§4 operator_read), platform_staff·support_access_grant SELECT. 고객·인증 비밀 테이블 GRANT 없음.
6. `bz_jobs`: tenant 목록 SELECT(테넌트 순회용, 해지·파기 열만).
7. 비밀 열은 열 GRANT에서 뺀다: `app_user.password_hash`, `user_totp.secret_kms_enc`, `mfa_recovery_code.code_hash`, `password_reset_token.token_hash`, `invitation.token_hash` → bz_app SELECT 불가(검증은 TASK-015의 DEFINER 함수).
8. **소유자 = bz_owner**: M2 끝에서 app/ref/audit의 모든 객체 소유자를 `bz_owner`로 옮긴다. FORCE RLS는 소유자에게도 적용되므로 DEFINER 함수는 내부에서 `set_config(…, true)`로 컨텍스트를 걸고 쓴다. 테스트(PGlite 슈퍼유저 연결)에서도 함수는 bz_owner 권한으로 돌아 운영과 같은 조건이 된다. 불변식 4 추가: app/ref/audit 객체 소유자 = bz_owner.
9. DEFINER 함수: `SET search_path = pg_catalog, pg_temp`, 객체는 스키마 한정, `REVOKE ALL FROM PUBLIC` 후 필요한 역할에만 EXECUTE.

## `app.signup_solo(email, password_hash, name) → (user_id, tenant_id)`
app_user + tenant(kind solo, name = 사용자 이름) + membership(owner, active, joined_at now()) 를 한 트랜잭션에. 이메일 중복은 23505 그대로. bz_app EXECUTE.

## done_when (tasks.md TASK-012)
테이블마다 FORCE RLS + 정책 + 열 GRANT가 같은 마이그레이션(불변식 + 테이블별 확인) / withTenant로 격리 테스트(테넌트 A↔B, 모든 tenant 테이블 자동 수집해 SELECT 0행·INSERT 거부) / 개인 가입 시 1인 조직 테넌트 생성.
추가: 권한 승격 차단(assistant 자기 배정, admin→owner 승격, planner 초대 발송), 비밀 열 SELECT 불가, operator·jobs 범위.

## 범위 밖
로그인·재설정·refresh·초대 수락 DEFINER 함수(TASK-015), app.role을 membership과 대조하는 DB 측 검증(API가 membership에서 설정 — 심층 방어는 후속 제안).

## 추가 결정 (구현 착수 시)
- **DEFINER 함수와 FORCE RLS**: 함수는 bz_owner로 돌고 FORCE RLS가 소유자에게도 걸린다. 소유자 전면 허용 정책(`TO bz_owner USING (true)`) 대신, 함수가 `set_config(…, true)`로 건 컨텍스트에 맞는 행만 쓸 수 있는 **좁은 INSERT 정책**(`TO bz_owner WITH CHECK (id = app.current_tenant())` 등)을 둔다. 함수는 이미 컨텍스트가 있으면 거부(가입은 로그인 전 동작)하고, 끝에서 컨텍스트를 빈 값으로 되돌린다.
- **함수 EXECUTE**: `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC` + 기본 권한 회수 후, 정책이 쓰는 헬퍼만 앱 역할에 GRANT(리뷰 010 M-4).
- **불변식 추가**: (4) app 스키마의 모든 테이블은 ENABLE+FORCE RLS(테넌트 무관 테이블 포함) (5) app·ref·audit 객체 소유자 = bz_owner.
- **격리 자동 테스트**: `tenant_id` 보유 테이블을 카탈로그에서 수집 → 각 테이블에 A·B 시드 행이 있어야 함(없으면 실패 = 새 테이블은 시드 추가 강제) → A 컨텍스트에서 B 행 SELECT·UPDATE·DELETE 0행, 그리고 모든 수집 테이블에 `app.current_tenant()`를 USING·WITH CHECK에 쓰는 permissive 정책이 있는지 확인.
