-- M2(1/2) tenancy_auth: 테넌트·계정·인증 (schema.md §3-2, TASK-012). 키 테이블은 0003_m2_keys(TASK-036).
-- 테이블마다 같은 파일 안에서 ENABLE+FORCE RLS·정책·열 단위 GRANT (§7 규칙 1).
-- 컨텍스트: 로그인 전 = 없음(DEFINER 함수만) / 로그인 후 = app.user_id / 테넌트 작업 = app.tenant_id·user_id·role.
-- 정책은 항상 app.current_role()처럼 스키마를 붙여 쓴다(SQL 키워드 current_role과 혼동 방지).

-- ───────── 테넌트 ─────────
CREATE TABLE app.tenant (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL DEFAULT 'solo' CHECK (kind IN ('solo','org')),  -- D-001a
  name           text NOT NULL,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closing','closed')),
  escrow_enabled boolean NOT NULL DEFAULT false,            -- [N30 대기] 결정 전 사용 금지
  escrow_quorum  smallint NOT NULL DEFAULT 1 CHECK (escrow_quorum BETWEEN 1 AND 3),
  closing_requested_at timestamptz,
  purge_after    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER tenant_touch BEFORE UPDATE ON app.tenant FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE app.app_user (                   -- 플랫폼 전역(여러 테넌트 소속 가능)
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL UNIQUE,
  email_verified_at timestamptz,
  password_hash   text,                       -- argon2id. bz_app SELECT 불가(검증은 DEFINER 함수, TASK-015)
  name            text NOT NULL,
  phone           text,
  company         text, dept text, duty text,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked','deleted')),
  key_setup_done_at timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE TRIGGER app_user_touch BEFORE UPDATE ON app.app_user FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE app.membership (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES app.tenant(id),
  user_id    uuid NOT NULL REFERENCES app.app_user(id),
  role       app.tenant_role NOT NULL,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended','left')),
  invited_by uuid REFERENCES app.app_user(id),
  joined_at  timestamptz, left_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE UNIQUE INDEX membership_one_owner ON app.membership(tenant_id) WHERE role = 'owner' AND status = 'active';
CREATE INDEX membership_user ON app.membership(user_id);

CREATE TABLE app.assistant_assignment (
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  assistant_user_id uuid NOT NULL REFERENCES app.app_user(id),
  planner_user_id   uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
  PRIMARY KEY (tenant_id, assistant_user_id, planner_user_id)
);

CREATE TABLE app.invitation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  email citext NOT NULL, role app.tenant_role NOT NULL CHECK (role <> 'owner'),
  token_hash bytea NOT NULL UNIQUE,           -- sha256(token). bz_app은 INSERT만, SELECT 불가
  expires_at timestamptz NOT NULL, accepted_at timestamptz, created_by uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.platform_staff (
  user_id uuid PRIMARY KEY REFERENCES app.app_user(id),
  role text NOT NULL CHECK (role IN ('operator','support')),
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.support_access_grant (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  staff_user_id uuid NOT NULL REFERENCES app.app_user(id),
  approved_by uuid NOT NULL REFERENCES app.app_user(id),
  reason text NOT NULL, starts_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
  revoked_at timestamptz, CHECK (expires_at > starts_at),
  CHECK (expires_at <= starts_at + interval '24 hours'),   -- D-030: 최대 24시간
  CHECK (approved_by <> staff_user_id)                      -- D-030: 자기 승인 금지
);

-- ───────── 인증 (테넌트 무관, 본인 범위) ─────────
CREATE TABLE app.auth_session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  active_tenant_id uuid REFERENCES app.tenant(id),
  device_key_id uuid,                         -- FK app.device_key(id)는 0003_m2_keys에서 추가
  mfa_verified_at timestamptz,
  mfa_method text CHECK (mfa_method IN ('totp','recovery_code')),
  ip inet, user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('logout','password_reset','refresh_reuse','device_revoked','key_loss','admin'))
);
CREATE INDEX auth_session_user ON app.auth_session(user_id) WHERE revoked_at IS NULL;
-- 폐기는 되돌릴 수 없다: 탈취 의심(refresh_reuse) 등으로 폐기된 계열을 API 실수·침해로 되살리지 못하게 한다.
CREATE FUNCTION app.auth_session_revoke_final() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.revoked_at IS NOT NULL AND (NEW.revoked_at IS DISTINCT FROM OLD.revoked_at
                                     OR NEW.revoke_reason IS DISTINCT FROM OLD.revoke_reason) THEN
    RAISE EXCEPTION 'auth_session % is revoked; revocation is final', OLD.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_session_revoke_final BEFORE UPDATE ON app.auth_session
  FOR EACH ROW EXECUTE FUNCTION app.auth_session_revoke_final();

CREATE TABLE app.password_reset_token (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES app.app_user(id),
  token_hash   bytea NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  requested_ip inet,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pwreset_one_open ON app.password_reset_token(user_id) WHERE used_at IS NULL;

CREATE TABLE app.user_totp (
  user_id         uuid PRIMARY KEY REFERENCES app.app_user(id),
  secret_kms_enc  bytea NOT NULL,
  kms_key_version smallint NOT NULL REFERENCES ref.kms_key_version(id),
  algorithm       text NOT NULL DEFAULT 'SHA1', digits smallint NOT NULL DEFAULT 6, period smallint NOT NULL DEFAULT 30,
  last_used_step  bigint,
  confirmed_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(), disabled_at timestamptz
);
CREATE TABLE app.mfa_recovery_code (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  code_hash bytea NOT NULL,
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

-- ───────── 기능 플래그 ─────────
CREATE TABLE ref.feature_flag (key text PRIMARY KEY, default_enabled boolean NOT NULL, description text);
CREATE TABLE app.tenant_feature_flag (
  tenant_id uuid NOT NULL REFERENCES app.tenant(id), key text NOT NULL REFERENCES ref.feature_flag(key),
  enabled boolean NOT NULL, changed_by uuid REFERENCES app.app_user(id), changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);
CREATE FUNCTION app.feature_enabled(p_tenant uuid, p_key text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT enabled FROM app.tenant_feature_flag WHERE tenant_id=p_tenant AND key=p_key),
                  (SELECT default_enabled FROM ref.feature_flag WHERE key=p_key), false) $$;

-- ───────── RLS ─────────
ALTER TABLE app.tenant               ENABLE ROW LEVEL SECURITY; ALTER TABLE app.tenant               FORCE ROW LEVEL SECURITY;
ALTER TABLE app.app_user             ENABLE ROW LEVEL SECURITY; ALTER TABLE app.app_user             FORCE ROW LEVEL SECURITY;
ALTER TABLE app.membership           ENABLE ROW LEVEL SECURITY; ALTER TABLE app.membership           FORCE ROW LEVEL SECURITY;
ALTER TABLE app.assistant_assignment ENABLE ROW LEVEL SECURITY; ALTER TABLE app.assistant_assignment FORCE ROW LEVEL SECURITY;
ALTER TABLE app.invitation           ENABLE ROW LEVEL SECURITY; ALTER TABLE app.invitation           FORCE ROW LEVEL SECURITY;
ALTER TABLE app.platform_staff       ENABLE ROW LEVEL SECURITY; ALTER TABLE app.platform_staff       FORCE ROW LEVEL SECURITY;
ALTER TABLE app.support_access_grant ENABLE ROW LEVEL SECURITY; ALTER TABLE app.support_access_grant FORCE ROW LEVEL SECURITY;
ALTER TABLE app.auth_session         ENABLE ROW LEVEL SECURITY; ALTER TABLE app.auth_session         FORCE ROW LEVEL SECURITY;
ALTER TABLE app.password_reset_token ENABLE ROW LEVEL SECURITY; ALTER TABLE app.password_reset_token FORCE ROW LEVEL SECURITY;
ALTER TABLE app.user_totp            ENABLE ROW LEVEL SECURITY; ALTER TABLE app.user_totp            FORCE ROW LEVEL SECURITY;
ALTER TABLE app.mfa_recovery_code    ENABLE ROW LEVEL SECURITY; ALTER TABLE app.mfa_recovery_code    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.tenant_feature_flag  ENABLE ROW LEVEL SECURITY; ALTER TABLE app.tenant_feature_flag  FORCE ROW LEVEL SECURITY;

-- tenant: 현재 테넌트 또는 내가 활성 구성원인 테넌트(테넌트 전환 목록). 수정은 owner/admin(이름만).
CREATE POLICY member_read ON app.tenant FOR SELECT TO bz_app, bz_crypto, bz_owner USING (
  id = app.current_tenant()
  OR EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = tenant.id
             AND m.user_id = app.current_user_id() AND m.status = 'active'));
CREATE POLICY admin_update ON app.tenant FOR UPDATE TO bz_app
  USING (id = app.current_tenant() AND app.current_role() IN ('owner','admin'))
  WITH CHECK (id = app.current_tenant() AND app.current_role() IN ('owner','admin'));
CREATE POLICY operator_read ON app.tenant FOR SELECT TO bz_operator USING (true);   -- schema §4
CREATE POLICY jobs_read     ON app.tenant FOR SELECT TO bz_jobs USING (true);       -- 테넌트 순회(해지·파기)
CREATE POLICY signup_insert ON app.tenant FOR INSERT TO bz_owner WITH CHECK (id = app.current_tenant());  -- signup_solo 전용

-- app_user: 본인, 또는 현재 테넌트의 구성원. 수정은 본인 프로필만.
CREATE POLICY self_read ON app.app_user FOR SELECT TO bz_app, bz_crypto, bz_owner USING (id = app.current_user_id());
-- D-026 3(#28 B1): 같은 테넌트의 active 구성원만. invited·suspended·left는 안 보인다(초대 대상 표시는 invitation.email).
CREATE POLICY tenant_member_read ON app.app_user FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.membership m WHERE m.user_id = app_user.id AND m.tenant_id = app.current_tenant()
          AND m.status = 'active'));
CREATE POLICY self_update ON app.app_user FOR UPDATE TO bz_app
  USING (id = app.current_user_id()) WITH CHECK (id = app.current_user_id());
CREATE POLICY operator_read ON app.app_user FOR SELECT TO bz_operator USING (true);
CREATE POLICY signup_insert ON app.app_user FOR INSERT TO bz_owner WITH CHECK (id = app.current_user_id());

-- 테넌트 소속 테이블 공통: tenant_isolation (모든 역할에 적용 → DEFINER 함수(bz_owner)도 컨텍스트 밖에 못 쓴다)
CREATE POLICY tenant_isolation ON app.membership
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.assistant_assignment
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.invitation
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.support_access_grant
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.tenant_feature_flag
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

-- membership: 내 소속 목록은 테넌트 밖에서도 본다(D-026 4: 테넌트 전환 목록용 명시적 예외, schema §4-2)
CREATE POLICY self_read ON app.membership FOR SELECT USING (user_id = app.current_user_id());

-- ── 권한 부여 테이블 공통 원칙(schema §4-0, D-026·D-027·D-030) ──
-- 1) API(bz_app) 쓰기는 owner/admin만. RESTRICTIVE·명령별 → SELECT 정책을 깨지 않는다(#26 확인 패턴).
--    TO bz_app: DEFINER 함수(bz_owner: 가입·초대 수락·소유권 이전)는 자기 검사를 따로 한다.
-- 2) 활성화(invited·left→active)는 본인 수락 DEFINER 함수(app.accept_invitation)만 → membership_guard 트리거.
-- 3) 역할 규칙(D-030)도 membership_guard 트리거: owner는 이전 함수로만, 자기 역할 변경 금지, admin은 planner/assistant만.
CREATE POLICY admin_write_ins ON app.membership AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.current_role() IN ('owner','admin'));
-- API로는 '초대됨' 상태로만 추가한다. 없으면 admin이 아무 사용자를 활성 구성원으로 넣고 연락처를 읽는다(I3·#28 B1).
CREATE POLICY invite_only_insert ON app.membership AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (status = 'invited' AND joined_at IS NULL);
CREATE POLICY admin_write_upd ON app.membership AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.current_role() IN ('owner','admin')) WITH CHECK (app.current_role() IN ('owner','admin'));

CREATE POLICY admin_write_ins ON app.assistant_assignment AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_write_upd ON app.assistant_assignment AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.current_role() IN ('owner','admin')) WITH CHECK (app.current_role() IN ('owner','admin'));

-- 초대장: admin은 planner/assistant만(D-030), owner는 admin까지. owner 초대는 CHECK(role <> 'owner')로 불가.
CREATE POLICY admin_write_ins ON app.invitation AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (created_by = app.current_user_id()
              AND (app.current_role() = 'owner' OR (app.current_role() = 'admin' AND role IN ('planner','assistant'))));
CREATE POLICY admin_write_del ON app.invitation AS RESTRICTIVE FOR DELETE TO bz_app
  USING (app.current_role() IN ('owner','admin'));
-- 초대 수락 함수 전용: 그 함수가 트랜잭션 로컬로 건 토큰 해시와 같은 행 하나만 보인다(테넌트 컨텍스트 전 조회).
CREATE POLICY accept_lookup ON app.invitation FOR SELECT TO bz_owner USING (
  token_hash = decode(NULLIF(current_setting('app.invite_token_hash', true), ''), 'hex'));

-- 대리 접속 승인(D-030): 승인자 = 본인, 그리고 실제로 이 테넌트의 active owner/admin(컨텍스트 role만 믿지 않음).
CREATE POLICY admin_write_ins ON app.support_access_grant AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.current_role() IN ('owner','admin') AND approved_by = app.current_user_id()
              AND EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = support_access_grant.tenant_id
                          AND m.user_id = support_access_grant.approved_by AND m.status = 'active'
                          AND m.role IN ('owner','admin')));
CREATE POLICY admin_write_upd ON app.support_access_grant AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.current_role() IN ('owner','admin')) WITH CHECK (app.current_role() IN ('owner','admin'));
CREATE POLICY staff_read ON app.support_access_grant FOR SELECT TO bz_operator
  USING (staff_user_id = app.current_user_id());

-- tenant_feature_flag(D-027, #28 B3): bz_app 쓰기 정책·GRANT 없음. 쓰기는 bz_operator(운영자 콘솔)·마이그레이션 시드만.
--   운영자 쓰기 경로(GRANT·정책·감사 flag_change)는 운영자 콘솔 TASK에서 추가한다.

-- membership 쓰기 규칙(트리거). SECURITY INVOKER라 current_user = 실제 실행 역할.
-- bz_owner(DEFINER 함수)·슈퍼유저(마이그레이션·시드)는 제외. 위반은 42501.
CREATE FUNCTION app.membership_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
DECLARE r text := app.current_role(); me uuid := app.current_user_id();
BEGIN
  IF current_user = 'bz_owner' OR (SELECT rolsuper FROM pg_roles WHERE rolname = current_user) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'owner' THEN
      RAISE EXCEPTION 'owner role is granted only by ownership transfer' USING ERRCODE = '42501';
    END IF;
    IF r = 'admin' AND NEW.role NOT IN ('planner','assistant') THEN
      RAISE EXCEPTION 'admin may add only planner/assistant' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW.status = 'active' AND OLD.status IN ('invited','left') THEN
    RAISE EXCEPTION 'membership activation requires the invitee''s acceptance (app.accept_invitation)' USING ERRCODE = '42501';
  END IF;
  IF NEW.joined_at IS DISTINCT FROM OLD.joined_at THEN
    RAISE EXCEPTION 'joined_at is set only by acceptance' USING ERRCODE = '42501';
  END IF;
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF OLD.role = 'owner' OR NEW.role = 'owner' THEN
      RAISE EXCEPTION 'owner role changes only by ownership transfer' USING ERRCODE = '42501';
    END IF;
    IF OLD.user_id = me THEN
      RAISE EXCEPTION 'cannot change own role' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF r = 'admin' AND (OLD.role NOT IN ('planner','assistant') OR NEW.role NOT IN ('planner','assistant')) THEN
    RAISE EXCEPTION 'admin may change only planner/assistant memberships' USING ERRCODE = '42501';
  END IF;
  -- 마지막 활성 owner의 강등·이탈·정지 금지(D-030). 같은 테넌트 컨텍스트라 RLS 안에서 확인된다.
  IF OLD.role = 'owner' AND OLD.status = 'active' AND (NEW.status <> 'active' OR NEW.role <> 'owner')
     AND NOT EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = OLD.tenant_id AND m.id <> OLD.id
                     AND m.role = 'owner' AND m.status = 'active') THEN
    RAISE EXCEPTION 'cannot demote or remove the last active owner' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER membership_guard BEFORE INSERT OR UPDATE ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_guard();

CREATE POLICY operator_read ON app.platform_staff FOR SELECT TO bz_operator USING (true);

-- 인증 테이블: 본인 행만. 생성·검증(로그인·재설정·TOTP 등록)은 DEFINER 함수(TASK-015).
CREATE POLICY self_read ON app.auth_session FOR SELECT TO bz_app USING (user_id = app.current_user_id());
CREATE POLICY self_update ON app.auth_session FOR UPDATE TO bz_app
  USING (user_id = app.current_user_id())
  WITH CHECK (user_id = app.current_user_id() AND (active_tenant_id IS NULL OR EXISTS (
    SELECT 1 FROM app.membership m WHERE m.tenant_id = auth_session.active_tenant_id
      AND m.user_id = app.current_user_id() AND m.status = 'active')));
CREATE POLICY self_read ON app.user_totp FOR SELECT TO bz_app USING (user_id = app.current_user_id());
CREATE POLICY self_read ON app.mfa_recovery_code FOR SELECT TO bz_app USING (user_id = app.current_user_id());
-- password_reset_token: 정책·GRANT 없음 = bz_app 접근 불가(DEFINER 함수 전용)

-- ───────── 열 단위 GRANT (비밀 열 제외) ─────────
GRANT SELECT (id, kind, name, status, escrow_enabled, escrow_quorum, closing_requested_at, purge_after, created_at, updated_at)
  ON app.tenant TO bz_app;
GRANT UPDATE (name) ON app.tenant TO bz_app;
GRANT SELECT (id, status) ON app.tenant TO bz_crypto;
GRANT SELECT (id, status, closing_requested_at, purge_after) ON app.tenant TO bz_jobs;
GRANT SELECT (id, kind, name, status, closing_requested_at, purge_after, created_at) ON app.tenant TO bz_operator;

GRANT SELECT (id, email, email_verified_at, name, phone, company, dept, duty, status, key_setup_done_at,
              created_at, updated_at, deleted_at) ON app.app_user TO bz_app;
GRANT UPDATE (name, phone, company, dept, duty) ON app.app_user TO bz_app;
GRANT SELECT (id, status) ON app.app_user TO bz_crypto;
GRANT SELECT (id, email, name, status, created_at) ON app.app_user TO bz_operator;

GRANT SELECT ON app.membership TO bz_app;
GRANT INSERT (tenant_id, user_id, role, status, invited_by) ON app.membership TO bz_app;
GRANT UPDATE (role, status, left_at) ON app.membership TO bz_app;   -- joined_at 없음(D-026 2)
GRANT SELECT (tenant_id, user_id, role, status) ON app.membership TO bz_crypto;

GRANT SELECT ON app.assistant_assignment TO bz_app;
GRANT INSERT (tenant_id, assistant_user_id, planner_user_id) ON app.assistant_assignment TO bz_app;
GRANT UPDATE (revoked_at) ON app.assistant_assignment TO bz_app;

GRANT SELECT (id, tenant_id, email, role, expires_at, accepted_at, created_by, created_at) ON app.invitation TO bz_app;
GRANT INSERT (tenant_id, email, role, token_hash, expires_at, created_by) ON app.invitation TO bz_app;
GRANT DELETE ON app.invitation TO bz_app;

GRANT SELECT ON app.platform_staff TO bz_operator;

GRANT SELECT ON app.support_access_grant TO bz_app, bz_operator;
GRANT INSERT (tenant_id, staff_user_id, approved_by, reason, starts_at, expires_at) ON app.support_access_grant TO bz_app;
GRANT UPDATE (revoked_at) ON app.support_access_grant TO bz_app;

GRANT SELECT (id, user_id, active_tenant_id, device_key_id, mfa_verified_at, mfa_method, ip, user_agent,
              created_at, last_seen_at, expires_at, revoked_at, revoke_reason) ON app.auth_session TO bz_app;
GRANT UPDATE (active_tenant_id, last_seen_at, revoked_at, revoke_reason) ON app.auth_session TO bz_app;

GRANT SELECT (user_id, kms_key_version, algorithm, digits, period, confirmed_at, created_at, disabled_at)
  ON app.user_totp TO bz_app;
GRANT SELECT (id, user_id, used_at, created_at) ON app.mfa_recovery_code TO bz_app;

GRANT SELECT ON ref.feature_flag TO bz_app, bz_crypto, bz_jobs, bz_operator;
GRANT SELECT ON app.tenant_feature_flag TO bz_app, bz_jobs;   -- 쓰기 GRANT 없음(D-027)

-- ───────── 개인 가입 (D-001a) ─────────
-- 로그인 전 동작이라 DEFINER. bz_owner로 돌며 FORCE RLS가 걸리므로 새 행에 맞춘 컨텍스트를 걸고 쓴 뒤 비운다.
CREATE FUNCTION app.signup_solo(p_email citext, p_password_hash text, p_name text)
RETURNS TABLE (user_id uuid, tenant_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := gen_random_uuid(); v_tenant uuid := gen_random_uuid();
BEGIN
  IF NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL
     OR NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'signup_solo must run without tenant/user context';
  END IF;
  PERFORM set_config('app.tenant_id', v_tenant::text, true),
          set_config('app.user_id', v_user::text, true),
          set_config('app.role', 'owner', true);
  INSERT INTO app.app_user (id, email, password_hash, name) VALUES (v_user, p_email, p_password_hash, p_name);
  INSERT INTO app.tenant (id, kind, name) VALUES (v_tenant, 'solo', p_name);
  INSERT INTO app.membership (tenant_id, user_id, role, status, joined_at) VALUES (v_tenant, v_user, 'owner', 'active', now());
  PERFORM set_config('app.tenant_id', '', true), set_config('app.user_id', '', true), set_config('app.role', '', true);
  RETURN QUERY SELECT v_user, v_tenant;
END $$;

-- ───────── 초대 수락 (D-026 2: invited→active의 유일한 경로) ─────────
-- 로그인한 본인(withUser: app.user_id만)이 초대 토큰의 sha256(= invitation.token_hash)을 내고 호출한다.
-- 초대 email = 본인 email, 미만료·미수락, 테넌트 active일 때만. 기존 invited·left 행은 활성화, 없으면 새로 만든다.
-- 거부는 모두 P0001(이유를 구분해 노출하지 않음 → 토큰·계정 존재 오라클 축소). API(TASK-015)가 이 함수를 부른다.
CREATE FUNCTION app.accept_invitation(p_token_hash bytea)
RETURNS TABLE (tenant_id uuid, membership_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_inv app.invitation%ROWTYPE; v_email app.app_user.email%TYPE;
        v_mid uuid; v_status text;
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN
    RAISE EXCEPTION 'accept_invitation requires user context only';
  END IF;
  PERFORM set_config('app.invite_token_hash', encode(p_token_hash, 'hex'), true);
  SELECT * INTO v_inv FROM app.invitation i WHERE i.token_hash = p_token_hash;   -- 잠금은 아래 조건부 UPDATE가 맡는다
  PERFORM set_config('app.invite_token_hash', '', true);
  SELECT u.email INTO v_email FROM app.app_user u WHERE u.id = v_user AND u.status = 'active';
  IF v_inv.id IS NULL OR v_inv.accepted_at IS NOT NULL OR v_inv.expires_at <= now()
     OR v_email IS NULL OR lower(v_inv.email::text) <> lower(v_email::text) THEN  -- citext 연산자는 search_path 밖(public)이라 명시
    RAISE EXCEPTION 'invitation not acceptable';
  END IF;
  -- 이 테넌트 행에만 쓰도록 컨텍스트를 건다(FORCE RLS가 bz_owner에도 걸림). role은 비워 둔다.
  PERFORM set_config('app.tenant_id', v_inv.tenant_id::text, true), set_config('app.role', '', true);
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_inv.tenant_id AND t.status = 'active') THEN
    RAISE EXCEPTION 'invitation not acceptable';
  END IF;
  SELECT m.id, m.status INTO v_mid, v_status FROM app.membership m
   WHERE m.tenant_id = v_inv.tenant_id AND m.user_id = v_user FOR UPDATE;
  IF v_mid IS NULL THEN
    INSERT INTO app.membership (tenant_id, user_id, role, status, invited_by, joined_at)
    VALUES (v_inv.tenant_id, v_user, v_inv.role, 'active', v_inv.created_by, now()) RETURNING id INTO v_mid;
  ELSIF v_status IN ('invited','left') THEN
    UPDATE app.membership SET role = v_inv.role, status = 'active', joined_at = now(), left_at = NULL,
                              invited_by = v_inv.created_by
     WHERE id = v_mid;
  ELSE
    RAISE EXCEPTION 'invitation not acceptable';   -- 이미 active·suspended
  END IF;
  -- 동시 수락 경합: 먼저 커밋한 쪽만 accepted_at을 채운다. 0행이면 전체 롤백.
  UPDATE app.invitation SET accepted_at = now() WHERE id = v_inv.id AND accepted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invitation not acceptable';
  END IF;
  PERFORM set_config('app.tenant_id', '', true);
  RETURN QUERY SELECT v_inv.tenant_id, v_mid;
END $$;

-- ───────── 함수 EXECUTE: PUBLIC 회수, 필요한 역할에만 ─────────
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
-- 이후 마이그레이션이 만드는 함수도 PUBLIC EXECUTE 없이 생기게 한다. 스키마 단위(IN SCHEMA)로는 기본 PUBLIC EXECUTE를
-- 회수할 수 없으므로 전역 형태를 쓴다(마이그레이터 역할 + bz_owner). 불변식이 PUBLIC EXECUTE 함수를 잡는다.
ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE bz_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app.current_user_id(), app.current_role(),
                          app.feature_enabled(uuid, text)
  TO bz_app, bz_crypto, bz_jobs, bz_operator;
GRANT EXECUTE ON FUNCTION app.signup_solo(citext, text, text) TO bz_app;
GRANT EXECUTE ON FUNCTION app.accept_invitation(bytea) TO bz_app;

-- ───────── 소유자 = bz_owner (FORCE RLS가 소유자에게도 걸림, DEFINER 함수 실행 주체) ─────────
-- 이후 마이그레이션도 끝에서 같은 블록을 둔다(불변식이 누락을 잡는다).
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT nspname FROM pg_namespace WHERE nspname IN ('app','ref','audit') LOOP
    EXECUTE format('ALTER SCHEMA %I OWNER TO bz_owner', o.nspname);
  END LOOP;
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) obj, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref','audit') AND c.relkind IN ('r','p','v','m','S')
             AND pg_get_userbyid(c.relowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER %s %s OWNER TO bz_owner',
                   CASE o.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END, o.obj);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
  FOR o IN SELECT format('%I.%I', n.nspname, t.typname) obj, t.typtype FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname IN ('app','ref','audit') AND t.typtype IN ('e','d') AND pg_get_userbyid(t.typowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER %s %s OWNER TO bz_owner', CASE o.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END, o.obj);
  END LOOP;
END $$;
