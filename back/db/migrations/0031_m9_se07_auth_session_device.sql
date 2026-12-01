-- SE-07 DB 부분(확장, D-061·schema v1.3 §11-2): 세션 정책·기기 바인딩 소지 증명(B1)·refresh 소지 증명(S3)·
-- 기기 등록·승인(K4·K6 단계 1)·TOTP 관리자 초기화와 일회성 코드(B2)·복구 코드 재등록·이메일 승인 표(단계 2용 자리).
-- 확장 단계라 기존 경로(0010 auth_session_create·2인자 auth_refresh_rotate, 0012 auth_session_bind_device)는 남긴다.
-- 다만 옛 refresh·바인딩은 옛 판 세션(policy_version 1 = auth_session_create)에만 동작하고, 새 판 세션(2 = admit)은
-- 거부해 B1·S3 우회를 막는다(SE-05 반박 C1). API(SE-07)가 새 경로로 바꾸는 같은 릴리스에서 옛 함수 3개를 회수한다.
-- 코드·토큰·nonce는 평문을 받지 않는다(API가 sha256 등으로 해시해 32바이트만 넘긴다). sealed challenge는 기기 공개키로
-- 봉인된 바이트라 다시 내줘도 안전하다(D-061 ① S3, GET /auth/session 재조회).
-- 감사 기록은 0010과 같이 API가 같은 트랜잭션에서 남긴다(여기서는 코드만 등록).

-- ───────── auth_session: 상태·절대 상한·revoke_reason ─────────
ALTER TABLE app.auth_session
  ADD COLUMN state text NOT NULL DEFAULT 'active' CHECK (state IN ('pending_device','active')),
  ADD COLUMN absolute_expires_at timestamptz,
  ADD COLUMN policy_version smallint NOT NULL DEFAULT 1 CHECK (policy_version IN (1, 2));   -- 1 = 0010 옛 경로, 2 = auth_session_admit
UPDATE app.auth_session SET absolute_expires_at = created_at + interval '7 days';   -- N-SE4: 생성 + 7일
ALTER TABLE app.auth_session ALTER COLUMN absolute_expires_at SET NOT NULL,
  ALTER COLUMN absolute_expires_at SET DEFAULT (now() + interval '7 days');
-- 기존 값 + device_replaced·concurrent_limit·totp_reset·pop_failed. key_loss는 이력 보존용(신규 사용 금지)
ALTER TABLE app.auth_session DROP CONSTRAINT auth_session_revoke_reason_check;
ALTER TABLE app.auth_session ADD CONSTRAINT auth_session_revoke_reason_check CHECK (revoke_reason IN (
  'logout','password_reset','refresh_reuse','device_revoked','key_loss','admin',
  'device_replaced','concurrent_limit','totp_reset','pop_failed'));
-- (SE-07 전환 뒤) CHECK (state <> 'active' OR device_key_id IS NOT NULL): 지금은 0010 auth_session_create가 기기 없는
-- active 세션을 만들어 걸 수 없다. 옛 경로를 회수할 때 추가한다.
GRANT SELECT (state, absolute_expires_at) ON app.auth_session TO bz_app;

-- ───────── app_user: 이메일 승인 잠금 (D-061 ⑥, B2) ─────────
ALTER TABLE app.app_user
  ADD COLUMN email_approval_blocked_until timestamptz,                  -- 비밀번호 재설정 + 24시간
  ADD COLUMN email_approval_locked boolean NOT NULL DEFAULT false,     -- TOTP 초기화·복구 재등록 뒤 true, 기존 기기·관리자 경로로 기기 1대 승인 시 false
  ADD COLUMN totp_reset_pending boolean NOT NULL DEFAULT false;        -- 관리자 초기화 뒤 true. 재등록(totp_begin)은 redeem한 일회성 코드가 있어야 하고 confirm 시 false (C4)

-- ───────── 기기 challenge (B1 바인딩·S3 refresh) ─────────
CREATE TABLE app.auth_device_challenge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES app.auth_session(id),
  device_key_id uuid NOT NULL REFERENCES app.device_key(id),
  purpose text NOT NULL CHECK (purpose IN ('bind','refresh')),
  nonce_hash bytea NOT NULL CHECK (octet_length(nonce_hash) = 32),
  sealed bytea NOT NULL CHECK (octet_length(sealed) BETWEEN 1 AND 1024),   -- 기기 공개키로 봉인한 nonce(재조회용)
  expires_at timestamptz NOT NULL,
  used_at timestamptz,                                                     -- 사용·실패·새 challenge로 대체 모두 여기서 닫는다(1회용)
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX auth_device_challenge_open ON app.auth_device_challenge(session_id, purpose) WHERE used_at IS NULL;

-- ───────── TOTP 초기화 일회성 코드 (B2) ─────────
CREATE TABLE app.totp_reset_ticket (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  target_user_id uuid NOT NULL REFERENCES app.app_user(id),
  issued_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  verified_method text NOT NULL CHECK (verified_method IN ('in_person','phone')),
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  expires_at timestamptz NOT NULL,                                       -- 발급 + 30분 [제안]
  used_at timestamptz, canceled_at timestamptz,
  approved_device_key_id uuid REFERENCES app.device_key(id),             -- 이 코드로 승인한 첫 기기(1대만)
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (issued_by_user_id <> target_user_id),
  CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX totp_reset_ticket_open ON app.totp_reset_ticket(target_user_id) WHERE used_at IS NULL AND canceled_at IS NULL;

-- ───────── 이메일 기기 승인 (K6 대체 경로, 함수는 단계 2 SE-08b) ─────────
CREATE TABLE app.device_email_approval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  device_key_id uuid NOT NULL REFERENCES app.device_key(id),             -- 승인 대상 = 대기 중인 그 기기
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  expires_at timestamptz NOT NULL,                                       -- 생성 + 15분
  used_at timestamptz, canceled_at timestamptz,
  requested_ip inet, requested_user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX device_email_approval_open ON app.device_email_approval(device_key_id)
  WHERE used_at IS NULL AND canceled_at IS NULL;

-- ───────── RLS: 새 표는 앱 역할에 정책·GRANT가 없다(DEFINER 함수 전용) ─────────
ALTER TABLE app.auth_device_challenge ENABLE ROW LEVEL SECURITY; ALTER TABLE app.auth_device_challenge FORCE ROW LEVEL SECURITY;
ALTER TABLE app.totp_reset_ticket     ENABLE ROW LEVEL SECURITY; ALTER TABLE app.totp_reset_ticket     FORCE ROW LEVEL SECURITY;
ALTER TABLE app.device_email_approval ENABLE ROW LEVEL SECURITY; ALTER TABLE app.device_email_approval FORCE ROW LEVEL SECURITY;
CREATE POLICY internal_auth ON app.auth_device_challenge TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY tenant_isolation ON app.totp_reset_ticket
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
-- 사용(redeem)·첫 기기 승인은 로그인 중이라 테넌트 컨텍스트가 없다 → 함수(bz_owner)만 대상 사용자 행을 읽고 고친다
CREATE POLICY internal_auth_read ON app.totp_reset_ticket FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_auth_upd  ON app.totp_reset_ticket FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);

-- ───────── 감사 코드 (schema §11-2) ─────────
INSERT INTO audit.action_code (code, description) VALUES
  ('session_bind_proof_failed', '세션 기기 바인딩 소지 증명 실패(B1)'),
  ('session_concurrent_revoke', '동시 세션 정책으로 세션 종료(K5: device_replaced·concurrent_limit)'),
  ('refresh_pop_failed', 'refresh 소지 증명 불일치로 세션 폐기(S3)'),
  ('totp_reset', 'owner·admin의 TOTP 초기화(D-061 ④)'),
  ('totp_reset_ticket_issue', 'TOTP 초기화 뒤 관리자 일회성 코드 발급(B2)'),
  ('totp_reenroll', 'TOTP 재등록(경로 device·admin_code·recovery_code)'),
  ('device_email_approval_request', '이메일 기기 승인 요청(K6)'),
  ('device_email_approval_confirm', '이메일 기기 승인 확정(K6)'),
  ('sensitive_full_view', '전체값 열람(K7, 값 없음)');

-- ───────── 세션 생성(N-SE4·B1) ─────────
-- 로그인(비밀번호 + TOTP) 직후. 사용자 행 잠금으로 동시 로그인을 직렬화한다. 세션은 항상 pending_device(policy 2)로 만들고
-- 기기 소지 증명(auth_session_bind_proven) 뒤에만 active가 된다. p_device = 클라이언트가 밝힌 기기(첫 기기 등록 전이면 NULL).
-- pending은 15분(bind 뒤 절대 상한 7일까지 연장). K5(device_replaced·concurrent_limit)는 증명 뒤 bind_proven에서 active에만
-- 건다 — 증명 안 된 세션이 증명된 세션을 밀어내지 못하게(C2). 여기서는 pending끼리만 최대 2개(오래된 것 concurrent_limit).
CREATE FUNCTION app.auth_session_admit(p_user uuid, p_device uuid, p_refresh_hash bytea, p_mfa_method text, p_ip inet, p_user_agent text)
RETURNS TABLE (session_id uuid, session_expires_at timestamptz, refresh_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_sid uuid := gen_random_uuid(); v_abs timestamptz := now() + interval '7 days';
        v_exp timestamptz := now() + interval '15 minutes'; v_rexp timestamptz := now() + interval '1 day';
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_refresh_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'session not created'; END IF;
  IF p_mfa_method IS DISTINCT FROM 'totp' OR NOT app.auth_totp_enabled(p_user) THEN
    RAISE EXCEPTION 'session not created (totp required)';
  END IF;
  PERFORM 1 FROM app.app_user u WHERE u.id = p_user AND u.status = 'active' AND u.deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'session not created'; END IF;
  IF p_device IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_device AND d.user_id = p_user
                                          AND d.status IN ('pending','active')) THEN
    RAISE EXCEPTION 'session not created';
  END IF;
  UPDATE app.auth_session a SET revoked_at = now(), revoke_reason = 'concurrent_limit'
   WHERE a.id IN (SELECT x.id FROM app.auth_session x
                   WHERE x.user_id = p_user AND x.state = 'pending_device' AND x.revoked_at IS NULL AND x.expires_at > now()
                   ORDER BY x.created_at DESC, x.id OFFSET 1);
  INSERT INTO app.auth_session (id, user_id, device_key_id, state, policy_version, mfa_verified_at, mfa_method, ip, user_agent,
                                expires_at, absolute_expires_at)
  VALUES (v_sid, p_user, p_device, 'pending_device', 2, now(), 'totp', p_ip, left(p_user_agent, 300), v_exp, v_abs);
  INSERT INTO app.refresh_token (session_id, token_hash, expires_at) VALUES (v_sid, p_refresh_hash, v_rexp);
  RETURN QUERY SELECT v_sid, v_exp, v_rexp;
END $$;

-- ───────── 기기 바인딩 challenge (B1) ─────────
-- 본인 pending 세션 + 본인 active 기기. 세션이 기기를 밝혔으면 그 기기만. 열린 bind challenge는 새 것으로 대체(닫음). 5분 [제안].
CREATE FUNCTION app.auth_bind_challenge_issue(p_session uuid, p_device uuid, p_nonce_hash bytea, p_sealed bytea)
RETURNS TABLE (challenge_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); s app.auth_session%ROWTYPE; v_id uuid := gen_random_uuid();
        v_exp timestamptz := now() + interval '5 minutes';
BEGIN
  SELECT * INTO s FROM app.auth_session a WHERE a.id = p_session AND a.user_id = v_user AND a.revoked_at IS NULL
     AND a.expires_at > now() AND a.absolute_expires_at > now() AND a.state = 'pending_device' FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'bind challenge: no pending session'; END IF;
  IF (s.device_key_id IS NOT NULL AND s.device_key_id <> p_device)
     OR NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_device AND d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'bind challenge: not an active device of the session';
  END IF;
  UPDATE app.auth_device_challenge c SET used_at = now() WHERE c.session_id = p_session AND c.purpose = 'bind' AND c.used_at IS NULL;
  INSERT INTO app.auth_device_challenge (id, session_id, device_key_id, purpose, nonce_hash, sealed, expires_at)
  VALUES (v_id, p_session, p_device, 'bind', p_nonce_hash, p_sealed, v_exp);
  RETURN QUERY SELECT v_id, v_exp;
END $$;

-- 소지 증명 확인(B1). challenge는 결과와 무관하게 닫힌다(1회용). 불일치면 ok=false(세션은 pending 유지, API가 감사
-- session_bind_proof_failed를 남기고 커밋). 일치하면 active + 기기 연결 + 만료를 절대 상한까지, 첫 refresh challenge
-- (API가 새로 봉인한 것) 저장, 그리고 K5를 증명된 active 세션에만 적용한다: 같은 기기 → device_replaced, 그 뒤 다른
-- active가 2개 이상이면 가장 최근 1개만 남기고 concurrent_limit. 폐기 id 배열은 API 감사(session_concurrent_revoke)·알림용.
CREATE FUNCTION app.auth_session_bind_proven(p_session uuid, p_challenge uuid, p_nonce_hash bytea,
                                             p_refresh_nonce_hash bytea, p_refresh_sealed bytea)
RETURNS TABLE (ok boolean, device_replaced uuid[], concurrent_revoked uuid[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); s app.auth_session%ROWTYPE; c app.auth_device_challenge%ROWTYPE;
        v_rep uuid[]; v_con uuid[];
BEGIN
  SELECT * INTO s FROM app.auth_session a WHERE a.id = p_session AND a.user_id = v_user AND a.revoked_at IS NULL
     AND a.expires_at > now() AND a.absolute_expires_at > now() AND a.state = 'pending_device' FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'bind: no pending session'; END IF;
  UPDATE app.auth_device_challenge x SET used_at = now()
   WHERE x.id = p_challenge AND x.session_id = p_session AND x.purpose = 'bind' AND x.used_at IS NULL AND x.expires_at > now()
  RETURNING * INTO c;
  IF c.id IS NULL THEN RAISE EXCEPTION 'bind: challenge not open'; END IF;
  IF p_nonce_hash IS NULL OR p_nonce_hash <> c.nonce_hash THEN
    RETURN QUERY SELECT false, '{}'::uuid[], '{}'::uuid[];
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = c.device_key_id AND d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'bind: device not active';
  END IF;
  PERFORM 1 FROM app.app_user u WHERE u.id = v_user FOR UPDATE;   -- 동시 바인딩 직렬화(K5)
  WITH r AS (
    UPDATE app.auth_session a SET revoked_at = now(), revoke_reason = 'device_replaced'
     WHERE a.user_id = v_user AND a.device_key_id = c.device_key_id AND a.id <> p_session AND a.state = 'active'
       AND a.revoked_at IS NULL AND a.expires_at > now()
    RETURNING a.id)
  SELECT array_agg(r.id) INTO v_rep FROM r;
  WITH r AS (
    UPDATE app.auth_session a SET revoked_at = now(), revoke_reason = 'concurrent_limit'
     WHERE a.id IN (SELECT x.id FROM app.auth_session x
                     WHERE x.user_id = v_user AND x.id <> p_session AND x.state = 'active' AND x.revoked_at IS NULL
                       AND x.expires_at > now() AND x.absolute_expires_at > now()
                     ORDER BY x.created_at DESC, x.id OFFSET 1)
    RETURNING a.id)
  SELECT array_agg(r.id) INTO v_con FROM r;
  UPDATE app.auth_session a SET state = 'active', device_key_id = c.device_key_id, expires_at = a.absolute_expires_at
   WHERE a.id = p_session;
  INSERT INTO app.auth_device_challenge (session_id, device_key_id, purpose, nonce_hash, sealed, expires_at)
  VALUES (p_session, c.device_key_id, 'refresh', p_refresh_nonce_hash, p_refresh_sealed, s.absolute_expires_at);
  RETURN QUERY SELECT true, COALESCE(v_rep, '{}'), COALESCE(v_con, '{}');
END $$;

-- 현재 열린 challenge(봉인본) 재조회: 새로고침·탭 종료 뒤 refresh 준비(S3, GET /auth/session). 본인 살아 있는 세션만.
CREATE FUNCTION app.auth_session_current_challenge(p_session uuid)
RETURNS TABLE (challenge_id uuid, purpose text, sealed bytea, expires_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user();
BEGIN
  RETURN QUERY SELECT c.id, c.purpose, c.sealed, c.expires_at
    FROM app.auth_device_challenge c JOIN app.auth_session a ON a.id = c.session_id
   WHERE c.session_id = p_session AND a.user_id = v_user AND a.revoked_at IS NULL AND a.expires_at > now()
     AND a.absolute_expires_at > now() AND c.used_at IS NULL AND c.expires_at > now()
     AND c.purpose = CASE a.state WHEN 'active' THEN 'refresh' ELSE 'bind' END;
END $$;

-- ───────── refresh 회전 + 소지 증명 (S3, 0010 2인자판의 후속) ─────────
-- outcome: rotated | superseded(10초 안 동시 회전, 세션 유지) | reuse_detected(세션 폐기) |
--          proof_required(증명 누락: 아무것도 바꾸지 않음 → 401) | pop_failed(불일치: 세션 폐기, API가 refresh_pop_failed 감사).
-- pending_device·만료·절대 상한(7일) 지난 세션은 예외. refresh 수명 1일(절대 상한을 넘지 않음).
CREATE FUNCTION app.auth_refresh_rotate(p_old_hash bytea, p_new_hash bytea, p_nonce_hash bytea,
                                        p_next_nonce_hash bytea, p_next_sealed bytea)
RETURNS TABLE (outcome text, session_id uuid, user_id uuid, active_tenant_id uuid, device_key_id uuid,
               mfa_verified_at timestamptz, mfa_method text, refresh_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.refresh_token%ROWTYPE; s app.auth_session%ROWTYPE; c app.auth_device_challenge%ROWTYPE; v_rexp timestamptz;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_new_hash) IS DISTINCT FROM 32 OR octet_length(p_next_nonce_hash) IS DISTINCT FROM 32
     OR p_next_sealed IS NULL THEN
    RAISE EXCEPTION 'refresh not accepted';
  END IF;
  SELECT * INTO t FROM app.refresh_token r WHERE r.token_hash = p_old_hash FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  SELECT * INTO s FROM app.auth_session a WHERE a.id = t.session_id FOR UPDATE;
  IF s.revoked_at IS NOT NULL OR s.expires_at <= now() OR s.absolute_expires_at <= now() OR s.state <> 'active' THEN
    RAISE EXCEPTION 'refresh not accepted';
  END IF;
  IF t.used_at IS NOT NULL THEN
    IF t.used_at > now() - interval '10 seconds' THEN
      RETURN QUERY SELECT 'superseded'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
      RETURN;
    END IF;
    UPDATE app.auth_session a SET revoked_at = now(), revoke_reason = 'refresh_reuse' WHERE a.id = s.id;
    RETURN QUERY SELECT 'reuse_detected'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF t.expires_at <= now() THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  SELECT * INTO c FROM app.auth_device_challenge x
   WHERE x.session_id = s.id AND x.purpose = 'refresh' AND x.used_at IS NULL AND x.expires_at > now() FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  IF p_nonce_hash IS NULL THEN
    RETURN QUERY SELECT 'proof_required'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  UPDATE app.auth_device_challenge x SET used_at = now() WHERE x.id = c.id;
  IF p_nonce_hash <> c.nonce_hash THEN
    UPDATE app.auth_session a SET revoked_at = now(), revoke_reason = 'pop_failed' WHERE a.id = s.id;
    RETURN QUERY SELECT 'pop_failed'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  UPDATE app.refresh_token r SET used_at = now() WHERE r.id = t.id;
  v_rexp := least(now() + interval '1 day', s.absolute_expires_at);
  INSERT INTO app.refresh_token (session_id, token_hash, parent_id, expires_at) VALUES (s.id, p_new_hash, t.id, v_rexp);
  INSERT INTO app.auth_device_challenge (session_id, device_key_id, purpose, nonce_hash, sealed, expires_at)
  VALUES (s.id, c.device_key_id, 'refresh', p_next_nonce_hash, p_next_sealed, s.absolute_expires_at);
  UPDATE app.auth_session a SET last_seen_at = now() WHERE a.id = s.id;
  RETURN QUERY SELECT 'rotated'::text, s.id, s.user_id, s.active_tenant_id, s.device_key_id, s.mfa_verified_at, s.mfa_method, v_rexp;
END $$;

-- ───────── 기기 등록·승인 (K4·K6 단계 1, device_enrollment를 쓰지 않는 단순판) ─────────
-- 새 기기(로그인한 본인): pending 기기만 만든다. active 3대(K4)면 거부("기존 기기 하나를 폐기"), 대기 기기도 3대까지.
CREATE FUNCTION app.device_register_pending(p_public_key bytea, p_alg text, p_platform text, p_label text, p_storage_persisted boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); v_gen int; v_id uuid := gen_random_uuid();
BEGIN
  IF p_alg IS DISTINCT FROM 'hpke-p256-sha256-aes256gcm' OR octet_length(p_public_key) IS DISTINCT FROM 65 OR get_byte(p_public_key, 0) <> 4 THEN
    RAISE EXCEPTION 'device register: unsupported public key';
  END IF;
  SELECT g.generation INTO v_gen FROM app.key_generation g WHERE g.user_id = v_user AND g.status = 'active' FOR UPDATE;
  IF v_gen IS NULL THEN RAISE EXCEPTION 'device register: no device yet (use first setup)'; END IF;
  IF (SELECT count(*) FROM app.device_key d WHERE d.user_id = v_user AND d.status = 'active') >= 3 THEN
    RAISE EXCEPTION 'device limit: at most 3 active devices per user';
  END IF;
  IF (SELECT count(*) FROM app.device_key d WHERE d.user_id = v_user AND d.status = 'pending') >= 3 THEN
    RAISE EXCEPTION 'device register: too many pending devices';
  END IF;
  INSERT INTO app.device_key (id, user_id, generation, alg, public_key, public_key_sha256, platform, label, status, storage_persisted)
  VALUES (v_id, v_user, v_gen, p_alg, p_public_key, sha256(p_public_key), p_platform, left(p_label, 50), 'pending', p_storage_persisted);
  RETURN v_id;
END $$;

-- 기존 기기 승인: 승인자 세션 = 본인 active 세션(기기 소지 증명으로 바인딩됨) + TOTP 5분 이내. 상한은 0017 트리거.
-- 승인되면 이메일 승인 잠금(B2)을 푼다.
CREATE FUNCTION app.device_approve(p_session uuid, p_pending uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user(); v_approver uuid;
BEGIN
  SELECT a.device_key_id INTO v_approver FROM app.auth_session a JOIN app.device_key d ON d.id = a.device_key_id
   WHERE a.id = p_session AND a.user_id = v_user AND a.state = 'active' AND a.revoked_at IS NULL AND a.expires_at > now()
     AND a.absolute_expires_at > now() AND a.mfa_verified_at > now() - interval '5 minutes' AND d.status = 'active';
  IF v_approver IS NULL THEN RAISE EXCEPTION 'device approve: approver session not proven or mfa stale'; END IF;
  UPDATE app.device_key SET status = 'active', approved_by_device_id = v_approver, approved_at = now()
   WHERE id = p_pending AND user_id = v_user AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'device approve: not a pending device of the user'; END IF;
  UPDATE app.app_user SET email_approval_locked = false WHERE id = v_user AND email_approval_locked;
END $$;

-- ───────── TOTP 관리자 초기화·일회성 코드 (D-061 ④, B2) ─────────
-- 공통 검사: 조직 테넌트, 호출자 = 그 테넌트 active owner·admin(membership으로 직접 확인), 자기 자신 불가,
-- admin → owner 불가, 대상 = 같은 테넌트 active 구성원, 호출자 세션 = 기기 증명된 active 세션 + TOTP 5분 이내(C3).
CREATE FUNCTION app.totp_admin_check(p_session uuid, p_target uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_tenant uuid := app.current_tenant(); v_role text; v_trole text;
BEGIN
  IF v_user IS NULL OR v_tenant IS NULL THEN RAISE EXCEPTION 'totp admin: requires tenant context'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenant x WHERE x.id = v_tenant AND x.kind = 'org') THEN RAISE EXCEPTION 'totp admin: org tenant only'; END IF;
  SELECT m.role::text INTO v_role FROM app.membership m WHERE m.tenant_id = v_tenant AND m.user_id = v_user AND m.status = 'active';
  SELECT m.role::text INTO v_trole FROM app.membership m WHERE m.tenant_id = v_tenant AND m.user_id = p_target AND m.status = 'active';
  IF v_role IS NULL OR v_role NOT IN ('owner','admin') OR v_trole IS NULL OR p_target = v_user
     OR (v_role = 'admin' AND v_trole = 'owner') THEN
    RAISE EXCEPTION 'totp admin: not allowed';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.auth_session a WHERE a.id = p_session AND a.user_id = v_user AND a.revoked_at IS NULL
                 AND a.state = 'active' AND a.expires_at > now() AND a.absolute_expires_at > now()
                 AND a.mfa_verified_at > now() - interval '5 minutes') THEN
    RAISE EXCEPTION 'totp admin: mfa stale';
  END IF;
END $$;

-- 초기화: 대상 TOTP·복구 코드 삭제, 대상 세션 전부 폐기(totp_reset), 이메일 승인 잠금. 폐기한 세션 수를 돌려준다.
-- 감사 totp_reset·본인/owner 알림은 API.
CREATE FUNCTION app.totp_admin_reset(p_session uuid, p_target uuid) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_n int;
BEGIN
  PERFORM app.totp_admin_check(p_session, p_target);
  DELETE FROM app.mfa_recovery_code r WHERE r.user_id = p_target;
  DELETE FROM app.user_totp u WHERE u.user_id = p_target;
  UPDATE app.auth_session a SET revoked_at = now(), revoke_reason = 'totp_reset' WHERE a.user_id = p_target AND a.revoked_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE app.app_user SET email_approval_locked = true, totp_reset_pending = true WHERE id = p_target;
  -- 다시 초기화하면 이전 티켓(redeem된 것 포함)은 모두 무효(반박 r1)
  UPDATE app.totp_reset_ticket k SET canceled_at = now() WHERE k.target_user_id = p_target AND k.canceled_at IS NULL;
  RETURN v_n;
END $$;

-- 일회성 코드 발급(대면·통화 확인 뒤). 대상이 TOTP 미등록(초기화된) 상태일 때만. 이전 코드(사용된 것 포함)는 취소. 30분 [제안].
CREATE FUNCTION app.totp_reset_ticket_issue(p_session uuid, p_target uuid, p_code_hash bytea, p_method text)
RETURNS TABLE (ticket_id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_id uuid := gen_random_uuid(); v_exp timestamptz := now() + interval '30 minutes';
BEGIN
  PERFORM app.totp_admin_check(p_session, p_target);
  IF app.auth_totp_enabled(p_target) THEN RAISE EXCEPTION 'totp ticket: target has totp'; END IF;
  UPDATE app.totp_reset_ticket k SET canceled_at = now()
   WHERE k.target_user_id = p_target AND k.canceled_at IS NULL;
  INSERT INTO app.totp_reset_ticket (id, tenant_id, target_user_id, issued_by_user_id, code_hash, verified_method, expires_at)
  VALUES (v_id, app.current_tenant(), p_target, app.current_user_id(), p_code_hash, p_method, v_exp);
  RETURN QUERY SELECT v_id, v_exp;
END $$;

-- 코드 사용(로그인 중, 비밀번호 확인 뒤·컨텍스트 없음): 맞으면 ticket id(→ API가 등록 모드 허용), 틀리면 NULL.
-- 5번 틀리면 코드 취소. TOTP가 이미 등록된 사용자는 NULL.
CREATE FUNCTION app.totp_reset_ticket_redeem(p_user uuid, p_code_hash bytea) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE k app.totp_reset_ticket%ROWTYPE;
BEGIN
  PERFORM app.auth_assert_no_context();
  SELECT * INTO k FROM app.totp_reset_ticket x
   WHERE x.target_user_id = p_user AND x.used_at IS NULL AND x.canceled_at IS NULL AND x.expires_at > now() FOR UPDATE;
  IF k.id IS NULL OR app.auth_totp_enabled(p_user) THEN RETURN NULL; END IF;
  IF p_code_hash IS NULL OR p_code_hash <> k.code_hash THEN
    UPDATE app.totp_reset_ticket x SET attempts = attempts + 1,
           canceled_at = CASE WHEN attempts + 1 >= 5 THEN now() END
     WHERE x.id = k.id;
    RETURN NULL;
  END IF;
  UPDATE app.totp_reset_ticket x SET used_at = now() WHERE x.id = k.id;
  RETURN k.id;
END $$;

-- 관리자 코드 경로의 첫 기기 승인(본인, 재등록을 마친 뒤): 사용한 지 30분 안의 내 코드 1개당 기기 1대. 잠금을 푼다.
CREATE FUNCTION app.device_approve_by_ticket(p_ticket uuid, p_pending uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.device_ctx_user();
BEGIN
  IF NOT app.auth_totp_enabled(v_user) THEN RAISE EXCEPTION 'device approve: totp not enrolled'; END IF;
  UPDATE app.totp_reset_ticket x SET approved_device_key_id = p_pending
   WHERE x.id = p_ticket AND x.target_user_id = v_user AND x.used_at > now() - interval '30 minutes'
     AND x.canceled_at IS NULL AND x.approved_device_key_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'device approve: ticket not usable'; END IF;
  UPDATE app.device_key SET status = 'active', approved_at = now()
   WHERE id = p_pending AND user_id = v_user AND status = 'pending';
  IF NOT FOUND THEN RAISE EXCEPTION 'device approve: not a pending device of the user'; END IF;
  UPDATE app.app_user SET email_approval_locked = false WHERE id = v_user;
END $$;

-- 복구 코드 재등록(D-061 ④, 본인 컨텍스트): 코드 1개가 맞으면 기존 시크릿·남은 코드 전부 폐기 + 이메일 승인 잠금.
-- 이어서 totp_begin·totp_accept(confirm, 새 코드 10개)로 등록하고 그 뒤 세션을 만든다. 틀리면 false.
CREATE FUNCTION app.totp_recovery_reenroll(p_code_hash bytea) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'recovery requires user context only'; END IF;
  IF NOT app.auth_totp_enabled(v_user) THEN RETURN false; END IF;
  -- 원자적으로 1개를 먼저 지운다: 동시 두 요청 중 하나만 true
  DELETE FROM app.mfa_recovery_code r WHERE r.user_id = v_user AND r.code_hash = p_code_hash AND r.used_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  DELETE FROM app.mfa_recovery_code r WHERE r.user_id = v_user;
  DELETE FROM app.user_totp u WHERE u.user_id = v_user;
  UPDATE app.app_user SET email_approval_locked = true WHERE id = v_user;
  RETURN true;
END $$;

-- ───────── 0010 함수 갱신(호환) ─────────
-- 로그인 조회에 email_approval_locked 추가(API는 열 이름으로 고른다)
DROP FUNCTION app.auth_login_lookup(citext);
CREATE FUNCTION app.auth_login_lookup(p_email citext)
RETURNS TABLE (user_id uuid, password_hash text, totp_enabled boolean, email_approval_locked boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.auth_assert_no_context();
  RETURN QUERY SELECT u.id, u.password_hash, app.auth_totp_enabled(u.id), u.email_approval_locked FROM app.app_user u
   WHERE lower(u.email::text) = lower(p_email::text) AND u.status = 'active' AND u.deleted_at IS NULL AND u.password_hash IS NOT NULL;
END $$;

-- 비밀번호 재설정: 0010과 같고, 성공 시 24시간 이메일 기기 승인 금지(D-061 ⑥)
CREATE OR REPLACE FUNCTION app.password_reset_consume(p_token_hash bytea, p_new_password_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.password_reset_token%ROWTYPE;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF p_new_password_hash IS NULL OR p_new_password_hash NOT LIKE '$argon2id$%' THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  UPDATE app.password_reset_token r SET used_at = now()
   WHERE r.token_hash = p_token_hash AND r.used_at IS NULL AND r.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  UPDATE app.app_user SET password_hash = p_new_password_hash, email_approval_blocked_until = now() + interval '24 hours', updated_at = now()
   WHERE id = t.user_id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  UPDATE app.auth_session SET revoked_at = now(), revoke_reason = 'password_reset' WHERE user_id = t.user_id AND revoked_at IS NULL;
  RETURN t.user_id;
END $$;

-- ───────── 옛 경로 봉쇄 (C1): 새 판(policy 2) 세션 거부 ─────────
-- 0010 2인자 refresh: 0010과 같고, policy 2 세션·절대 상한 지난 세션은 거부(증명 없이 access를 얻는 우회 차단)
CREATE OR REPLACE FUNCTION app.auth_refresh_rotate(p_old_hash bytea, p_new_hash bytea)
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
  IF s.policy_version <> 1 THEN RAISE EXCEPTION 'refresh not accepted (use proof-of-possession refresh)'; END IF;
  IF s.revoked_at IS NOT NULL OR s.expires_at <= now() OR s.absolute_expires_at <= now() THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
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

-- 0012 기기 id만으로 바인딩: 0012와 같고, policy 2 세션은 거부(바인딩은 auth_session_bind_proven만)
CREATE OR REPLACE FUNCTION app.auth_session_bind_device(p_session uuid, p_device uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'bind device requires user context'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = p_device AND d.user_id = v_user AND d.status = 'active') THEN
    RAISE EXCEPTION 'bind device: not an active device of the user';
  END IF;
  UPDATE app.auth_session SET device_key_id = p_device
   WHERE id = p_session AND user_id = v_user AND revoked_at IS NULL AND expires_at > now() AND policy_version = 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'bind device: session not found'; END IF;
END $$;

-- ───────── 재등록 강제 (C4, B2) ─────────
-- 관리자 초기화 뒤(totp_reset_pending)에는 30분 안에 redeem한 내 일회성 코드가 있어야 등록을 시작할 수 있다.
-- 나머지는 0010과 같다. 등록 확정(totp_accept confirm)이 표식을 내린다. 그 전에는 TOTP가 없어 admit(세션)이 안 되므로
-- 민감 작업이 막히고, email_approval_locked가 남아 이메일 기기 승인도 막힌다(SE-08b가 확인).
-- (기존 기기 증명 경로 ①은 세션 없는 기기 증명 수단이 필요해 SE-07에서 이 검사에 추가한다)
CREATE OR REPLACE FUNCTION app.totp_begin(p_secret_enc bytea, p_kms_key_version smallint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id();
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'totp_begin requires user context only'; END IF;
  IF app.auth_totp_enabled(v_user) THEN RAISE EXCEPTION 'totp already enabled'; END IF;
  IF EXISTS (SELECT 1 FROM app.app_user u WHERE u.id = v_user AND u.totp_reset_pending)
     -- 가장 최근 티켓만(r1): 발급·재초기화가 이전 티켓을 모두 취소하므로 취소 안 된 티켓 = 가장 최근 것
     AND NOT EXISTS (SELECT 1 FROM app.totp_reset_ticket k WHERE k.target_user_id = v_user
                      AND k.used_at > now() - interval '30 minutes' AND k.canceled_at IS NULL) THEN
    RAISE EXCEPTION 'totp_begin: reset requires admin one-time code';
  END IF;
  INSERT INTO app.user_totp (user_id, secret_kms_enc, kms_key_version)
  VALUES (v_user, p_secret_enc, p_kms_key_version)
  ON CONFLICT (user_id) DO UPDATE SET secret_kms_enc = excluded.secret_kms_enc, kms_key_version = excluded.kms_key_version,
    confirmed_at = NULL, disabled_at = NULL, last_used_step = NULL, failed_count = 0, locked_until = NULL, created_at = now();
END $$;

CREATE OR REPLACE FUNCTION app.totp_accept(p_step bigint, p_confirm boolean, p_recovery_code_hashes bytea[]) RETURNS void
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
    UPDATE app.app_user SET totp_reset_pending = false WHERE id = v_user AND totp_reset_pending;
  ELSIF t.confirmed_at IS NULL THEN
    RAISE EXCEPTION 'totp not confirmed';
  END IF;
  UPDATE app.user_totp SET last_used_step = p_step, failed_count = 0, locked_until = NULL,
         confirmed_at = CASE WHEN p_confirm THEN now() ELSE confirmed_at END
   WHERE user_id = v_user;
END $$;

-- ───────── 소유·실행 권한 ─────────
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref') AND c.relkind = 'r' AND pg_get_userbyid(c.relowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER TABLE %s OWNER TO bz_owner', o.t);
  END LOOP;
END $$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.auth_login_lookup(citext),
  app.auth_session_admit(uuid, uuid, bytea, text, inet, text),
  app.auth_bind_challenge_issue(uuid, uuid, bytea, bytea),
  app.auth_session_bind_proven(uuid, uuid, bytea, bytea, bytea),
  app.auth_session_current_challenge(uuid),
  app.auth_refresh_rotate(bytea, bytea, bytea, bytea, bytea),
  app.device_register_pending(bytea, text, text, text, boolean),
  app.device_approve(uuid, uuid),
  app.totp_admin_reset(uuid, uuid),
  app.totp_reset_ticket_issue(uuid, uuid, bytea, text),
  app.totp_reset_ticket_redeem(uuid, bytea),
  app.device_approve_by_ticket(uuid, uuid),
  app.totp_recovery_reenroll(bytea)
  TO bz_app;
