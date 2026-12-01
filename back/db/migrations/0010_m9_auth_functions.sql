-- M9 auth functions(§7 M9 = M8 이후 교차 테이블 함수·정책 보강 자리, M2 인증 테이블 대상): 로그인·세션·refresh 회전·비밀번호 재설정·TOTP·백업 코드 (schema.md §3-2, D-002a/b, D-024, TASK-015 DB 부분)
-- 앱(bz_app)은 password_hash·token_hash·TOTP 시크릿을 직접 읽거나 쓰지 못한다(0002 GRANT). 이 함수들만 그 경로다.
-- 서버가 하는 일(DB가 못 하는 것): 비밀번호 argon2id 검증, TOTP 코드 계산, JWT 서명, 토큰 원문 생성(256bit) → 여기에는 해시만 넘긴다.
-- DB가 강제하는 것:
--  · refresh 1회용 회전. 이미 쓴 토큰을 다시 내면 세션(계열) 전체 폐기(refresh_reuse). 동시 회전 경합은 10초 유예 [제안] 안에서만 '밀림'으로 보고 폐기하지 않음
--  · TOTP를 켠(confirmed) 사용자는 세션을 MFA 없이 만들 수 없다(D-002b: 선택이지만 켜면 필수)
--  · TOTP 같은 시간 스텝 재사용 금지(replay), 실패 5회면 15분 잠금 [제안]
--  · 재설정 토큰 1회·30분, 새 요청 시 이전 미사용 토큰 무효, 재설정 성공 시 그 사용자의 모든 세션 폐기
-- 거부는 이유를 구분하지 않는 P0001 (토큰·계정 존재 오라클 축소). 결과 구분이 필요한 refresh만 outcome 값으로 돌려준다.

ALTER TABLE app.user_totp ADD COLUMN failed_count smallint NOT NULL DEFAULT 0 CHECK (failed_count >= 0);
ALTER TABLE app.user_totp ADD COLUMN locked_until timestamptz;
ALTER TABLE app.mfa_recovery_code ADD CONSTRAINT mfa_recovery_code_hash_unique UNIQUE (user_id, code_hash);

-- 함수 안에서 RLS가 bz_owner에도 걸리므로(FORCE) 내부 정책으로 연다. 각 함수가 대상 행을 직접 고른다.
CREATE POLICY internal_auth ON app.auth_session      TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_auth ON app.refresh_token     TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_auth ON app.password_reset_token TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_auth ON app.user_totp         TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_auth ON app.mfa_recovery_code TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_auth_read ON app.app_user FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_auth_pw ON app.app_user FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);

CREATE FUNCTION app.auth_assert_no_context() RETURNS void LANGUAGE plpgsql STABLE SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NULLIF(current_setting('app.tenant_id', true), '') IS NOT NULL OR NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN
    RAISE EXCEPTION 'auth function must run without tenant/user context';
  END IF;
END $$;

CREATE FUNCTION app.auth_totp_enabled(p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS
  $$ SELECT EXISTS (SELECT 1 FROM app.user_totp t WHERE t.user_id = p_user AND t.confirmed_at IS NOT NULL AND t.disabled_at IS NULL) $$;

-- ───────── 로그인 ─────────
-- 비밀번호 검증용 조회(로그인 전, 컨텍스트 없음). 없는 email이면 0행 — API는 같은 시간이 걸리도록 가짜 해시로 검증한다.
CREATE FUNCTION app.auth_login_lookup(p_email citext)
RETURNS TABLE (user_id uuid, password_hash text, totp_enabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.auth_assert_no_context();
  RETURN QUERY SELECT u.id, u.password_hash, app.auth_totp_enabled(u.id) FROM app.app_user u
   WHERE lower(u.email::text) = lower(p_email::text) AND u.status = 'active' AND u.deleted_at IS NULL AND u.password_hash IS NOT NULL;
END $$;

-- 비밀번호(+TOTP) 검증을 마친 API가 세션을 만든다. TOTP를 켠 사용자는 p_mfa_method 필수.
-- 세션 30일·refresh 14일 [제안](세션 만료를 넘지 않음).
CREATE FUNCTION app.auth_session_create(p_user uuid, p_refresh_hash bytea, p_mfa_method text, p_ip inet, p_user_agent text)
RETURNS TABLE (session_id uuid, session_expires_at timestamptz, refresh_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_sid uuid := gen_random_uuid(); v_exp timestamptz := now() + interval '30 days'; v_rexp timestamptz;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_refresh_hash) <> 32 THEN RAISE EXCEPTION 'session not created'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.app_user u WHERE u.id = p_user AND u.status = 'active' AND u.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'session not created';
  END IF;
  IF p_mfa_method IS NULL AND app.auth_totp_enabled(p_user) THEN RAISE EXCEPTION 'session not created (mfa required)'; END IF;
  IF p_mfa_method IS NOT NULL AND p_mfa_method NOT IN ('totp','recovery_code') THEN RAISE EXCEPTION 'session not created'; END IF;
  v_rexp := least(now() + interval '14 days', v_exp);
  INSERT INTO app.auth_session (id, user_id, mfa_verified_at, mfa_method, ip, user_agent, expires_at)
  VALUES (v_sid, p_user, CASE WHEN p_mfa_method IS NULL THEN NULL ELSE now() END, p_mfa_method, p_ip, left(p_user_agent, 300), v_exp);
  INSERT INTO app.refresh_token (session_id, token_hash, expires_at) VALUES (v_sid, p_refresh_hash, v_rexp);
  RETURN QUERY SELECT v_sid, v_exp, v_rexp;
END $$;

-- ───────── refresh 회전 ─────────
-- outcome: rotated(새 토큰 발급) | superseded(10초 안 동시 회전에 밀림, 세션 유지) | reuse_detected(세션 폐기됨).
-- 토큰이 없거나 만료·세션 폐기·만료면 예외. reuse_detected는 폐기를 커밋해야 하므로 예외가 아니라 결과로 돌려준다.
CREATE FUNCTION app.auth_refresh_rotate(p_old_hash bytea, p_new_hash bytea)
RETURNS TABLE (outcome text, session_id uuid, user_id uuid, active_tenant_id uuid, device_key_id uuid,
               mfa_verified_at timestamptz, mfa_method text, refresh_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.refresh_token%ROWTYPE; s app.auth_session%ROWTYPE; v_rexp timestamptz;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_new_hash) <> 32 THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  SELECT * INTO t FROM app.refresh_token r WHERE r.token_hash = p_old_hash FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  SELECT * INTO s FROM app.auth_session a WHERE a.id = t.session_id FOR UPDATE;
  IF s.revoked_at IS NOT NULL OR s.expires_at <= now() THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  IF t.used_at IS NOT NULL THEN
    IF t.used_at > now() - interval '10 seconds' THEN
      RETURN QUERY SELECT 'superseded'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
      RETURN;
    END IF;
    UPDATE app.auth_session SET revoked_at = now(), revoke_reason = 'refresh_reuse' WHERE id = s.id;
    RETURN QUERY SELECT 'reuse_detected'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF t.expires_at <= now() THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  UPDATE app.refresh_token SET used_at = now() WHERE id = t.id;
  v_rexp := least(now() + interval '14 days', s.expires_at);
  INSERT INTO app.refresh_token (session_id, token_hash, parent_id, expires_at) VALUES (s.id, p_new_hash, t.id, v_rexp);
  UPDATE app.auth_session SET last_seen_at = now() WHERE id = s.id;
  RETURN QUERY SELECT 'rotated'::text, s.id, s.user_id, s.active_tenant_id, s.device_key_id, s.mfa_verified_at, s.mfa_method, v_rexp;
END $$;

-- 로그아웃: refresh 쿠키만으로(access 만료 후에도) 그 세션을 폐기. 모르는 토큰이면 조용히 false.
CREATE FUNCTION app.auth_logout(p_refresh_hash bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_sid uuid;
BEGIN
  PERFORM app.auth_assert_no_context();
  SELECT r.session_id INTO v_sid FROM app.refresh_token r WHERE r.token_hash = p_refresh_hash;
  IF v_sid IS NULL THEN RETURN false; END IF;
  UPDATE app.auth_session SET revoked_at = now(), revoke_reason = 'logout' WHERE id = v_sid AND revoked_at IS NULL;
  RETURN true;
END $$;

-- access 토큰 검증 보조: 세션이 살아 있는가(폐기 즉시 반영이 필요한 민감 경로용). 본인 세션만.
CREATE FUNCTION app.auth_session_active(p_session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS
  $$ SELECT EXISTS (SELECT 1 FROM app.auth_session s WHERE s.id = p_session AND s.user_id = app.current_user_id()
                     AND s.revoked_at IS NULL AND s.expires_at > now()) $$;

-- ───────── 비밀번호 재설정 (D-002a: 이메일 복구. 비밀번호만 바뀌고 복호화 키·TOTP는 그대로) ─────────
-- 있는 계정이면 토큰을 만들고 true. API는 결과와 무관하게 같은 응답을 준다(계정 존재 노출 금지).
CREATE FUNCTION app.password_reset_request(p_email citext, p_token_hash bytea, p_ip inet) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_token_hash) <> 32 THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  SELECT u.id INTO v_user FROM app.app_user u
   WHERE lower(u.email::text) = lower(p_email::text) AND u.status = 'active' AND u.deleted_at IS NULL;
  IF v_user IS NULL THEN RETURN false; END IF;
  UPDATE app.password_reset_token SET used_at = now() WHERE user_id = v_user AND used_at IS NULL;   -- 이전 링크 무효
  INSERT INTO app.password_reset_token (user_id, token_hash, expires_at, requested_ip)
  VALUES (v_user, p_token_hash, now() + interval '30 minutes', p_ip);
  RETURN true;
END $$;

CREATE FUNCTION app.password_reset_consume(p_token_hash bytea, p_new_password_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.password_reset_token%ROWTYPE;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF p_new_password_hash IS NULL OR p_new_password_hash NOT LIKE '$argon2id$%' THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  UPDATE app.password_reset_token r SET used_at = now()
   WHERE r.token_hash = p_token_hash AND r.used_at IS NULL AND r.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  UPDATE app.app_user SET password_hash = p_new_password_hash, updated_at = now() WHERE id = t.user_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  UPDATE app.auth_session SET revoked_at = now(), revoke_reason = 'password_reset' WHERE user_id = t.user_id AND revoked_at IS NULL;
  RETURN t.user_id;
END $$;

-- ───────── TOTP (본인 컨텍스트: withUser) ─────────
-- 시크릿은 서버 KeyProvider로 봉투 암호화(totp_secret 용도)한 바이트만 받는다. 이미 켠 사용자는 끄기 전에는 다시 등록 불가.
CREATE FUNCTION app.totp_begin(p_secret_enc bytea, p_kms_key_version smallint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'totp_begin requires user context only'; END IF;
  IF app.auth_totp_enabled(v_user) THEN RAISE EXCEPTION 'totp already enabled'; END IF;
  INSERT INTO app.user_totp (user_id, secret_kms_enc, kms_key_version)
  VALUES (v_user, p_secret_enc, p_kms_key_version)
  ON CONFLICT (user_id) DO UPDATE SET secret_kms_enc = excluded.secret_kms_enc, kms_key_version = excluded.kms_key_version,
    confirmed_at = NULL, disabled_at = NULL, last_used_step = NULL, failed_count = 0, locked_until = NULL, created_at = now();
END $$;

-- 코드 검증에 쓸 재료(본인). 잠겨 있으면 예외.
CREATE FUNCTION app.totp_material()
RETURNS TABLE (secret_kms_enc bytea, kms_key_version smallint, algorithm text, digits smallint, period smallint,
               last_used_step bigint, confirmed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'totp requires user context only'; END IF;
  IF EXISTS (SELECT 1 FROM app.user_totp t WHERE t.user_id = v_user AND t.locked_until > now()) THEN
    RAISE EXCEPTION 'totp locked' USING ERRCODE = 'P0002';
  END IF;
  RETURN QUERY SELECT t.secret_kms_enc, t.kms_key_version, t.algorithm, t.digits, t.period, t.last_used_step, t.confirmed_at IS NOT NULL
    FROM app.user_totp t WHERE t.user_id = v_user AND t.disabled_at IS NULL;
END $$;

-- 맞은 코드의 시간 스텝을 기록(같은 스텝·이전 스텝 재사용 거부). p_confirm이면 등록 확정과 백업 코드 교체를 같이 한다.
CREATE FUNCTION app.totp_accept(p_step bigint, p_confirm boolean, p_recovery_code_hashes bytea[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); t app.user_totp%ROWTYPE;
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'totp requires user context only'; END IF;
  SELECT * INTO t FROM app.user_totp u WHERE u.user_id = v_user AND u.disabled_at IS NULL FOR UPDATE;
  IF t.user_id IS NULL OR t.locked_until > now() THEN RAISE EXCEPTION 'totp not accepted'; END IF;
  IF t.last_used_step IS NOT NULL AND p_step <= t.last_used_step THEN RAISE EXCEPTION 'totp not accepted (replay)'; END IF;
  IF p_confirm THEN
    IF t.confirmed_at IS NOT NULL THEN RAISE EXCEPTION 'totp already enabled'; END IF;
    IF cardinality(p_recovery_code_hashes) IS DISTINCT FROM 10 THEN RAISE EXCEPTION 'totp confirm needs 10 recovery codes'; END IF;
    DELETE FROM app.mfa_recovery_code WHERE user_id = v_user;
    INSERT INTO app.mfa_recovery_code (user_id, code_hash) SELECT v_user, h FROM unnest(p_recovery_code_hashes) h;
  ELSIF t.confirmed_at IS NULL THEN
    RAISE EXCEPTION 'totp not confirmed';
  END IF;
  UPDATE app.user_totp SET last_used_step = p_step, failed_count = 0, locked_until = NULL,
         confirmed_at = CASE WHEN p_confirm THEN now() ELSE confirmed_at END
   WHERE user_id = v_user;
END $$;

-- 틀린 코드: 5번째 실패에서 15분 잠금 [제안]
CREATE FUNCTION app.totp_reject() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'totp requires user context only'; END IF;
  UPDATE app.user_totp SET failed_count = failed_count + 1,
         locked_until = CASE WHEN failed_count + 1 >= 5 THEN now() + interval '15 minutes' ELSE locked_until END
   WHERE user_id = v_user;
END $$;

-- 백업 코드 1회 사용. 서버 페퍼 HMAC 해시로 찾는다. 맞으면 true(잠금 해제는 하지 않음 — 잠금은 TOTP 코드에만 걸린다).
CREATE FUNCTION app.mfa_recovery_code_use(p_code_hash bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_id uuid;
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'recovery requires user context only'; END IF;
  IF NOT app.auth_totp_enabled(v_user) THEN RETURN false; END IF;
  UPDATE app.mfa_recovery_code SET used_at = now()
   WHERE user_id = v_user AND code_hash = p_code_hash AND used_at IS NULL RETURNING id INTO v_id;
  RETURN v_id IS NOT NULL;
END $$;

-- step-up: 본인 세션의 mfa 시각 갱신(TOTP·백업 코드 검증 직후 API가 호출, 새 access 토큰 mfa_at의 원천)
CREATE FUNCTION app.auth_session_mfa(p_session uuid, p_method text) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_at timestamptz;
BEGIN
  IF p_method NOT IN ('totp','recovery_code') THEN RAISE EXCEPTION 'mfa not recorded'; END IF;
  UPDATE app.auth_session SET mfa_verified_at = now(), mfa_method = p_method
   WHERE id = p_session AND user_id = app.current_user_id() AND revoked_at IS NULL AND expires_at > now()
  RETURNING mfa_verified_at INTO v_at;
  IF v_at IS NULL THEN RAISE EXCEPTION 'mfa not recorded'; END IF;
  RETURN v_at;
END $$;

-- ───────── EXECUTE ─────────
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.auth_login_lookup(citext), app.auth_session_create(uuid, bytea, text, inet, text),
  app.auth_refresh_rotate(bytea, bytea), app.auth_logout(bytea), app.auth_session_active(uuid),
  app.password_reset_request(citext, bytea, inet), app.password_reset_consume(bytea, text),
  app.totp_begin(bytea, smallint), app.totp_material(), app.totp_accept(bigint, boolean, bytea[]), app.totp_reject(),
  app.mfa_recovery_code_use(bytea), app.auth_session_mfa(uuid, text)
  TO bz_app;

-- ───────── 소유자 = bz_owner (0002~0009와 같은 블록) ─────────
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) obj, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref','audit') AND c.relkind IN ('r','p','v','m','S')
             AND pg_get_userbyid(c.relowner) <> 'bz_owner'
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
                             AND d.deptype IN ('a','i')) LOOP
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
