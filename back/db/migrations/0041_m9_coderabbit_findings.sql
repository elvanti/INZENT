-- CodeRabbit 전체 점검(2026-12-01) 나머지 지적 중 DB 를 바꾸는 것. 0000–0040 은 고치지 않는다.

-- ───────── 고객 생성 재전송 판정(멱등 I-5) ─────────
-- 클라이언트가 정한 id 로 다시 보낸 요청을 "지금 행"이 아니라 "첫 요청"과 비교한다. 그사이 다른 사람이 고객을 고치면
-- 진짜 재전송이 409 가 되고, 고친 내용과 같은 다른 요청이 201 이 됐다. 정규화한 입력(담당자 + 필드)의 SHA-256. 예전 행은 NULL
ALTER TABLE app.customer ADD COLUMN create_request_sha256 bytea CHECK (octet_length(create_request_sha256) = 32);
GRANT SELECT (create_request_sha256), INSERT (create_request_sha256) ON app.customer TO bz_app;

-- ───────── 쓰기 수신자 키의 세대 ─────────
-- /recipient-keys 는 키를 SECURITY DEFINER recipient_keys 로, 세대는 key_generation 직접 조회(RLS: 본인 행만)로 읽었다.
-- 보조자·관리자가 담당 설계사 대신 쓸 때 키는 오고 세대는 NULL 이라 클라이언트가 봉투를 만들지 못했다. 같은 검사로 세대를 돌려준다
CREATE FUNCTION app.recipient_generation(p_owner uuid) RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM 1 FROM app.recipient_keys(p_owner) LIMIT 1; -- 같은 테넌트 구성원 검사(아니면 같은 예외)
  RETURN (SELECT g.generation FROM app.key_generation g WHERE g.user_id = p_owner AND g.status = 'active');
END $$;
ALTER FUNCTION app.recipient_generation(uuid) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.recipient_generation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.recipient_generation(uuid) TO bz_app;

-- ───────── 진료 메모 저장 여부 ─────────
-- 민감정보 PUT 이 보내지 않은 항목의 있음/없음을 true 로 답했다. 주민번호(rrn_stored, 0036)와 같이 내용 없는 계산 열을 둔다
ALTER TABLE app.customer ADD COLUMN medical_note_stored boolean GENERATED ALWAYS AS (medical_note_enc IS NOT NULL) STORED;
GRANT SELECT (medical_note_stored) ON app.customer TO bz_app;

-- ───────── 감사 로그: 운영자 역할은 0행 ─────────
-- 0004 는 bz_operator 에 SELECT 를 주고 "정책 없음 = 0행"이라 적었지만, TO 없는 tenant_isolation 은 PUBLIC(모든 역할)에 걸려
-- 운영자 접속이 app.tenant_id 를 정하면 그 테넌트 감사 메타를 읽었다. 운영 열람이 정해질 때까지(TASK-017) 막는다
CREATE POLICY operator_none ON audit.audit_log AS RESTRICTIVE FOR SELECT TO bz_operator USING (false);

-- ───────── 옛(policy 1) 세션의 수명을 절대 상한(7일, 0031)에 맞춘다 ─────────
-- 로그인은 아직 0010 auth_session_create 를 쓴다. 0031 이후 7일이 지나면 refresh 가 거부되는데, 생성·회전은 30일·14일을 알리고
-- auth_session_active 는 그 뒤에도 true 였다(access 토큰 확인이 살아 있는 세션으로 봤다)
CREATE OR REPLACE FUNCTION app.auth_session_create(p_user uuid, p_refresh_hash bytea, p_mfa_method text, p_ip inet, p_user_agent text)
RETURNS TABLE (session_id uuid, session_expires_at timestamptz, refresh_expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_sid uuid := gen_random_uuid(); v_exp timestamptz := now() + interval '7 days'; v_rexp timestamptz;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_refresh_hash) <> 32 THEN RAISE EXCEPTION 'session not created'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.app_user u WHERE u.id = p_user AND u.status = 'active' AND u.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'session not created';
  END IF;
  IF p_mfa_method IS NULL AND app.auth_totp_enabled(p_user) THEN RAISE EXCEPTION 'session not created (mfa required)'; END IF;
  IF p_mfa_method IS NOT NULL AND p_mfa_method NOT IN ('totp','recovery_code') THEN RAISE EXCEPTION 'session not created'; END IF;
  v_rexp := least(now() + interval '14 days', v_exp);
  INSERT INTO app.auth_session (id, user_id, mfa_verified_at, mfa_method, ip, user_agent, expires_at, absolute_expires_at)
  VALUES (v_sid, p_user, CASE WHEN p_mfa_method IS NULL THEN NULL ELSE now() END, p_mfa_method, p_ip, left(p_user_agent, 300), v_exp, v_exp);
  INSERT INTO app.refresh_token (session_id, token_hash, expires_at) VALUES (v_sid, p_refresh_hash, v_rexp);
  RETURN QUERY SELECT v_sid, v_exp, v_rexp;
END $$;

CREATE OR REPLACE FUNCTION app.auth_session_active(p_session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS
  $$ SELECT EXISTS (SELECT 1 FROM app.auth_session s WHERE s.id = p_session AND s.user_id = app.current_user_id()
                     AND s.revoked_at IS NULL AND s.expires_at > now() AND s.absolute_expires_at > now()) $$;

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
  -- 사용 시각은 실제 시각(clock_timestamp)으로 쓰고 비교한다: now()(트랜잭션 시작)로 쓰면 잠금을 기다린 회전의 기록이 앞당겨져
  -- 커밋 직후의 중복 요청이 10초 유예 밖으로 보여 재사용으로 오판, 세션이 폐기됐다
  IF t.used_at IS NOT NULL THEN
    IF t.used_at > clock_timestamp() - interval '10 seconds' THEN
      RETURN QUERY SELECT 'superseded'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
      RETURN;
    END IF;
    UPDATE app.auth_session SET revoked_at = now(), revoke_reason = 'refresh_reuse' WHERE id = s.id;
    RETURN QUERY SELECT 'reuse_detected'::text, s.id, s.user_id, NULL::uuid, NULL::uuid, NULL::timestamptz, NULL::text, NULL::timestamptz;
    RETURN;
  END IF;
  IF t.expires_at <= now() THEN RAISE EXCEPTION 'refresh not accepted'; END IF;
  UPDATE app.refresh_token SET used_at = clock_timestamp() WHERE id = t.id;
  v_rexp := least(now() + interval '14 days', s.expires_at, s.absolute_expires_at);
  INSERT INTO app.refresh_token (session_id, token_hash, parent_id, expires_at) VALUES (s.id, p_new_hash, t.id, v_rexp);
  UPDATE app.auth_session SET last_seen_at = now() WHERE id = s.id;
  RETURN QUERY SELECT 'rotated'::text, s.id, s.user_id, s.active_tenant_id, s.device_key_id, s.mfa_verified_at, s.mfa_method, v_rexp;
END $$;

-- ───────── 비밀번호 재설정 링크 발급을 사용자 단위로 직렬화 ─────────
-- 두 요청이 동시에 "이전 링크 무효"를 끝낸 뒤 각자 넣으면 두 링크가 모두 살아 있었다(오래된 링크가 새 요청 뒤에도 쓰인다)
CREATE OR REPLACE FUNCTION app.password_reset_request(p_email citext, p_token_hash bytea, p_ip inet) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid;
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_token_hash) <> 32 THEN RAISE EXCEPTION 'reset not accepted'; END IF;
  SELECT u.id INTO v_user FROM app.app_user u
   WHERE lower(u.email::text) = lower(p_email::text) AND u.status = 'active' AND u.deleted_at IS NULL FOR UPDATE;
  IF v_user IS NULL THEN RETURN false; END IF;
  UPDATE app.password_reset_token SET used_at = now() WHERE user_id = v_user AND used_at IS NULL;   -- 이전 링크 무효
  INSERT INTO app.password_reset_token (user_id, token_hash, expires_at, requested_ip)
  VALUES (v_user, p_token_hash, now() + interval '30 minutes', p_ip);
  RETURN true;
END $$;

-- ───────── 청구 자식 행 편집·문서 등록은 청구 행을 잠근 뒤 상태를 본다 ─────────
-- draft 를 읽고 멈춘 사이 청구가 signed 로 바뀌면, 편집은 그대로 쓰이고 0024 무효화(뒤에 잠금)는 signed 를 보고 건너뛰어
-- 옛 내용에 대한 서명이 살아남았다. 0024 와 같은 FOR NO KEY UPDATE(같은 트랜잭션 재잠금은 대기 없음, 잠금 승격 교착 없음)
CREATE OR REPLACE FUNCTION app.assert_claim_draft(p_claim uuid, p_what text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s app.claim_status;
BEGIN
  SELECT status INTO s FROM app.claim WHERE id = p_claim FOR NO KEY UPDATE;
  IF s IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION '%: claim % is % (only draft can be edited)', p_what, p_claim, s; END IF;
END $$;

-- 문서 등록: signed 를 읽고 멈춘 사이 draft 로 돌아가면 복귀의 무효화가 아직 없는 문서를 놓쳐 draft 청구에 살아 있는 문서가 남았다
CREATE OR REPLACE FUNCTION app.claim_document_before_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE c record; tgt record;
BEGIN
  SELECT t.claim_id, t.form_layout_id INTO tgt FROM app.claim_target t WHERE t.id = NEW.claim_target_id;
  SELECT cl.id, cl.status, cl.owner_user_id, cl.sign_mode INTO c FROM app.claim cl WHERE cl.id = tgt.claim_id FOR SHARE;
  IF c.status NOT IN ('signed','document_ready') THEN
    RAISE EXCEPTION 'claim % is % (documents are registered after signing)', c.id, c.status;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.file_object f WHERE f.id = NEW.file_id AND f.owner_user_id = c.owner_user_id
                 AND f.purpose = 'claim_document' AND f.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'document file % is not a live claim_document file of the claim owner', NEW.file_id;
  END IF;
  IF NEW.form_layout_id IS DISTINCT FROM tgt.form_layout_id AND NEW.form_layout_id IS NOT NULL THEN
    RAISE EXCEPTION 'document layout % differs from the target layout', NEW.form_layout_id;
  END IF;
  IF c.sign_mode = 'untact' AND NEW.commitment_verified IS NOT TRUE THEN
    RAISE EXCEPTION 'untact claim document requires a verified commitment';
  END IF;
  IF NEW.superseded_by IS NOT NULL OR NEW.invalidated_at IS NOT NULL THEN
    RAISE EXCEPTION 'claim_document must be inserted live';
  END IF;
  UPDATE app.claim_document SET superseded_by = NEW.id
   WHERE claim_target_id = NEW.claim_target_id AND kind = NEW.kind AND superseded_by IS NULL AND invalidated_at IS NULL;
  RETURN NEW;
END $$;

-- ───────── 취소된 청구의 전송 기록 ─────────
-- sending 청구를 canceled 로 바꿔도 열린 전송 기록은 그대로였다: 대기(queued) 기록은 나중에 보낼 수 있었고, 진행 중(sending) 기록의
-- 결과가 오면 대상이 delivered 로 바뀌었다(청구는 canceled 그대로). 취소 때 대기 기록은 취소하고, 진행 중 기록의 결과는 기록만 남긴다
CREATE FUNCTION app.claim_cancel_transmissions() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE app.claim_transmission x SET status = 'canceled'
    FROM app.claim_target t WHERE t.id = x.claim_target_id AND t.claim_id = NEW.id AND x.status = 'queued';
  RETURN NULL;
END $$;
CREATE TRIGGER claim_cancel_transmissions AFTER UPDATE OF status ON app.claim
  FOR EACH ROW WHEN (NEW.status = 'canceled' AND OLD.status IS DISTINCT FROM 'canceled')
  EXECUTE FUNCTION app.claim_cancel_transmissions();

CREATE OR REPLACE FUNCTION app.claim_transmission_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_claim uuid; v_canceled boolean;
BEGIN
  SELECT t.claim_id INTO v_claim FROM app.claim_target t WHERE t.id = NEW.claim_target_id;
  v_canceled := EXISTS (SELECT 1 FROM app.claim c WHERE c.id = v_claim AND c.status = 'canceled');
  -- 취소된 청구: 진행 중이던 전송의 끝난 결과(delivered·failed)는 대상에도 남긴다(sending 으로 남아 진행 중으로 세지 않게).
  -- 청구 상태는 움직이지 않는다(롤업 없음). 끝나지 않은 상태로의 변경은 무시한다(대기 기록 취소는 위 트리거가 대상까지 canceled 로)
  IF v_canceled AND NEW.status NOT IN ('delivered','failed','canceled') THEN RETURN NULL; END IF;
  UPDATE app.claim_target SET status = NEW.status::text::app.target_status WHERE id = NEW.claim_target_id;
  IF NOT v_canceled AND NEW.status IN ('delivered','failed','canceled') THEN PERFORM app.claim_delivery_rollup(v_claim); END IF;
  RETURN NULL;
END $$;

-- ───────── 대리 작성 청구의 민감 값 감사 ─────────
-- 0023 감사는 UPDATE 만 봤다: 배정된 보조자가 민감 값(values_enc)을 담아 청구를 만들면 claim_sensitive_change 가 남지 않았다(값은 넣지 않는다)
CREATE FUNCTION app.claim_insert_values_enc() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_actor uuid := app.current_user_id();
BEGIN
  IF v_actor IS NOT NULL AND v_actor <> NEW.owner_user_id THEN
    PERFORM audit.append(NEW.tenant_id, 'user', v_actor, 'claim_sensitive_change', 'claim', NEW.id, 'values_enc', NULL, NULL, NULL, NULL, NULL,
      jsonb_build_object('reason', 'values_enc_changed', 'op', 'set', 'invalidated', 0, 'revoked', 0, 'delegate', true));
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER claim_insert_values_enc AFTER INSERT ON app.claim
  FOR EACH ROW WHEN (NEW.values_enc IS NOT NULL) EXECUTE FUNCTION app.claim_insert_values_enc();

ALTER FUNCTION app.claim_cancel_transmissions() OWNER TO bz_owner;
ALTER FUNCTION app.claim_insert_values_enc() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.claim_cancel_transmissions(), app.claim_insert_values_enc() FROM PUBLIC;

-- ───────── 0032 운전 구분 채우기 다시 ─────────
-- 0032 의 UPDATE 는 마이그레이터(NOBYPASSRLS, bz_owner 구성원)로 테넌트 문맥 없이 돌아 FORCE RLS(tenant_isolation)에 0행이 걸렸다.
-- 운영 DB 의 기존 고객은 driving_type 이 비었을 수 있다. 0040 과 같이 FORCE 를 잠시 풀고 같은 규칙으로 채운다(이미 채운 행은 그대로)
ALTER TABLE app.customer NO FORCE ROW LEVEL SECURITY;
UPDATE app.customer SET driving_type = CASE WHEN is_driver THEN 'private' ELSE 'none' END
 WHERE driving_type IS NULL AND is_driver IS NOT NULL;
ALTER TABLE app.customer FORCE ROW LEVEL SECURITY;

-- ───────── 서명 링크: 청구 → 요청 순서로 잠근다 ─────────
-- 제출은 요청 행을 먼저 잠그고 서명 삽입(0023)에서 청구를 FOR SHARE 로 잠갔다. 설계사의 draft 복귀는 청구를 먼저 잠그고 요청을
-- 회수(0008)하므로 둘이 엇갈리면 교착으로 한쪽이 중단됐다. 링크 경로 전부(sigreq_lock)가 청구를 먼저 잠근다(0040 ④ 만료 판정 그대로)
CREATE OR REPLACE FUNCTION app.sigreq_lock(p_token_hash bytea) RETURNS app.signature_request
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE; v_claim uuid;
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'signing link: public context only'; END IF;
  SELECT claim_id INTO v_claim FROM app.signature_request WHERE token_hash = p_token_hash;
  IF v_claim IS NULL THEN RAISE EXCEPTION 'signing link not usable'; END IF;
  -- SHARE 면 같은 링크 동시 호출 둘이 모두 청구를 쥔 채 요청 잠금을 기다리고, 먼저 간 제출의 청구 UPDATE(signed)가 교착된다.
  -- UPDATE 와 같은 세기(NO KEY UPDATE)로 잠가 청구에서 줄 세운다(자식 행의 FK KEY SHARE 는 막지 않는다)
  PERFORM 1 FROM app.claim WHERE id = v_claim FOR NO KEY UPDATE;
  SELECT * INTO r FROM app.signature_request WHERE token_hash = p_token_hash FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'signing link not usable'; END IF;
  PERFORM app.sigreq_public_ctx(r.tenant_id);
  IF r.status IN ('pending','opened') AND r.expires_at <= clock_timestamp() THEN
    UPDATE app.signature_request SET status = 'expired' WHERE id = r.id;
    r.status := 'expired';
  END IF;
  RETURN r;
END $$;

-- ───────── 서명 링크 만료 표시를 남기는 정리 호출 ─────────
-- 키 조회·제출은 만료된 링크에서 예외로 끝나 sigreq_lock 의 expired 표시가 함께 되돌려졌다(링크가 opened 로 남아 청구의 열린 링크
-- 자리를 차지). API 가 거부 뒤 따로 이 함수를 불러 만료만 커밋한다. 결과는 상태 문자열뿐(링크 내용 없음)
CREATE FUNCTION app.sigreq_settle(p_token_hash bytea) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE;
BEGIN
  r := app.sigreq_lock(p_token_hash);
  PERFORM app.sigreq_public_ctx(NULL);
  RETURN r.status::text;
END $$;
ALTER FUNCTION app.sigreq_settle(bytea) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.sigreq_settle(bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.sigreq_settle(bytea) TO bz_app;

-- ───────── 시드 덮어쓰기 기록의 이전 해시 ─────────
-- 이전 값을 잠그지 않고 읽어, 같은 행을 겹쳐 덮어쓰면 두 번째 기록의 old_sha256 이 실제 바로 앞 값이 아니었다. 행을 잠그고 읽는다
CREATE OR REPLACE FUNCTION ref.seed_overwrite_template(p_id uuid, p_schema jsonb) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ref AS $$
DECLARE v_old jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.deployment_env) THEN
    RAISE EXCEPTION 'seed overwrite refused: ref.deployment_env is not set (non-production bootstrap only)';
  END IF;
  SELECT schema INTO v_old FROM ref.claim_template WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim_template % not found', p_id; END IF;
  PERFORM set_config('app.seed_overwrite', 'on', true);
  UPDATE ref.claim_template SET schema = p_schema WHERE id = p_id;
  PERFORM set_config('app.seed_overwrite', 'off', true);
  INSERT INTO ref.seed_overwrite_log (kind, row_id, old_sha256, new_sha256)
    VALUES ('claim_template', p_id, sha256(convert_to(v_old::text, 'UTF8')), sha256(convert_to(p_schema::text, 'UTF8')));
END $$;
CREATE OR REPLACE FUNCTION ref.seed_overwrite_layout(p_id uuid, p_field_map jsonb) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, ref AS $$
DECLARE v_old jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.deployment_env) THEN
    RAISE EXCEPTION 'seed overwrite refused: ref.deployment_env is not set (non-production bootstrap only)';
  END IF;
  SELECT field_map INTO v_old FROM ref.claim_form_layout WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim_form_layout % not found', p_id; END IF;
  PERFORM set_config('app.seed_overwrite', 'on', true);
  UPDATE ref.claim_form_layout SET field_map = p_field_map WHERE id = p_id;
  PERFORM set_config('app.seed_overwrite', 'off', true);
  INSERT INTO ref.seed_overwrite_log (kind, row_id, old_sha256, new_sha256)
    VALUES ('claim_form_layout', p_id, sha256(convert_to(v_old::text, 'UTF8')), sha256(convert_to(p_field_map::text, 'UTF8')));
END $$;
