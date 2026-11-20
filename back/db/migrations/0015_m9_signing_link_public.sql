-- M9 signing link public (TASK-075, F16, D-031): 고객이 로그인 없이 링크 토큰만으로 서명하는 경로.
-- 고객 페이지(API의 공개 경로, bz_app 연결, 사용자·테넌트 컨텍스트 없음)는 아래 DEFINER 함수만 부른다. 토큰 해시를 아는 것이 권한이다.
-- DB가 강제하는 것:
--  · 열람(open): 시간이 지난 링크는 expired로 남기고, pending→opened. 응답은 최소 정보(가린 피보험자 이름·역할·만료)
--  · 2차 확인(verify): 생년월일 비교를 DB 안에서 한다(생년월일이 API·고객에게 나가지 않음). 행 잠금으로 동시 시도 N개가
--    1회 시도로 N번 추측하지 못하게(D-031 규칙 2), 실패마다 attempts+1, 한도에서 영구 locked(종착)
--  · 수신자 키(keys): 확인 통과(verified_at)한 열린 링크만, 청구 담당 planner의 현재 세대 active 기기 공개키
--  · 제출(submit): 확인 통과·열림·미만료·토큰 일치일 때만(D-031 규칙 3). 고객 브라우저가 planner 기기 공개키로 래핑한 새 DEK
--    (created_by = customer_link, 소유자 = 청구 담당자) + 암호문 서명 이미지 파일 + 비대면 서명 행. 요청 역할을 모두 받으면
--    링크 submitted, 청구 awaiting_signature → signed
-- 이 함수들은 실행 동안만 그 청구의 테넌트 컨텍스트를 걸고(FORCE RLS가 bz_owner에도 걸림) 끝나면 비운다.

CREATE POLICY internal_customer_link ON app.data_key_wrap FOR INSERT TO bz_owner WITH CHECK (true);
CREATE POLICY internal_customer_link ON app.data_key FOR INSERT TO bz_owner WITH CHECK (true);
CREATE POLICY internal_customer_link ON app.file_object FOR INSERT TO bz_owner WITH CHECK (true);
CREATE POLICY internal_customer_link ON app.claim FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_read ON app.customer_bank_account FOR SELECT TO bz_owner USING (true);

CREATE FUNCTION app.sigreq_public_ctx(p_tenant uuid) RETURNS void LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM set_config('app.tenant_id', COALESCE(p_tenant::text, ''), true), set_config('app.user_id', '', true), set_config('app.role', '', true);
END $$;

-- 토큰으로 링크 한 행을 잠그고 가져온다(없으면 예외 — 이유 구분 없음). 시간이 지난 열린 링크는 expired로 바꿔 남긴다.
CREATE FUNCTION app.sigreq_lock(p_token_hash bytea) RETURNS app.signature_request
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE;
BEGIN
  IF NULLIF(current_setting('app.user_id', true), '') IS NOT NULL THEN RAISE EXCEPTION 'signing link: public context only'; END IF;
  SELECT * INTO r FROM app.signature_request WHERE token_hash = p_token_hash FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'signing link not usable'; END IF;
  PERFORM app.sigreq_public_ctx(r.tenant_id);
  IF r.status IN ('pending','opened') AND r.expires_at <= now() THEN
    UPDATE app.signature_request SET status = 'expired' WHERE id = r.id;
    r.status := 'expired';
  END IF;
  RETURN r;
END $$;

CREATE FUNCTION app.sigreq_open(p_token_hash bytea)
RETURNS TABLE (status text, roles text[], insured_name_masked text, insurers text[], expires_at timestamptz, remaining_attempts int, verified boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE; v_name text;
BEGIN
  r := app.sigreq_lock(p_token_hash);
  IF r.status = 'pending' THEN
    UPDATE app.signature_request SET status = 'opened', opened_at = now() WHERE id = r.id;
    r.status := 'opened';
    PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'sigreq_open', 'signature_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL, '{}');
  END IF;
  SELECT c.insured_name INTO v_name FROM app.claim c WHERE c.id = r.claim_id;
  RETURN QUERY SELECT r.status::text, r.roles::text[],
    left(v_name, 1) || repeat('*', greatest(char_length(v_name) - 1, 1)),
    ARRAY(SELECT i.short_name FROM app.claim_target t JOIN ref.insurer i ON i.id = t.insurer_id WHERE t.claim_id = r.claim_id ORDER BY t.seq),
    r.expires_at, greatest(r.max_attempts - r.attempts, 0), r.verified_at IS NOT NULL;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 2차 확인: 피보험 고객 생년월일과 비교(DB 안). 결과만 돌려준다.
CREATE FUNCTION app.sigreq_verify(p_token_hash bytea, p_birth_date date)
RETURNS TABLE (ok boolean, status text, remaining_attempts int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE; v_birth date; v_attempts int;
BEGIN
  r := app.sigreq_lock(p_token_hash);
  IF r.status <> 'opened' THEN
    RETURN QUERY SELECT false, r.status::text, 0;
    PERFORM app.sigreq_public_ctx(NULL);
    RETURN;
  END IF;
  SELECT cu.birth_date INTO v_birth FROM app.claim c JOIN app.customer cu ON cu.id = c.insured_customer_id WHERE c.id = r.claim_id;
  IF v_birth IS NULL THEN RAISE EXCEPTION 'signing link: insured birth date unknown'; END IF;
  IF p_birth_date IS NOT NULL AND p_birth_date = v_birth THEN
    UPDATE app.signature_request SET verified_at = now() WHERE id = r.id;
    RETURN QUERY SELECT true, 'opened'::text, greatest(r.max_attempts - r.attempts, 0);
  ELSE
    v_attempts := r.attempts + 1;
    UPDATE app.signature_request sr SET attempts = v_attempts,
           status = CASE WHEN v_attempts >= r.max_attempts THEN 'locked'::app.sigreq_status ELSE sr.status END
     WHERE sr.id = r.id;
    IF v_attempts >= r.max_attempts THEN
      PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'sigreq_locked', 'signature_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL, '{}');
    END IF;
    RETURN QUERY SELECT false, CASE WHEN v_attempts >= r.max_attempts THEN 'locked' ELSE 'opened' END, greatest(r.max_attempts - v_attempts, 0);
  END IF;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

CREATE FUNCTION app.sigreq_recipient_keys(p_token_hash bytea)
RETURNS TABLE (tenant_id uuid, generation int, device_key_id uuid, alg text, public_key bytea)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE; v_owner uuid;
BEGIN
  r := app.sigreq_lock(p_token_hash);
  IF r.status <> 'opened' OR r.verified_at IS NULL THEN RAISE EXCEPTION 'signing link not verified'; END IF;
  SELECT owner_user_id INTO v_owner FROM app.claim WHERE id = r.claim_id;
  RETURN QUERY SELECT r.tenant_id, g.generation, d.id, d.alg, d.public_key
    FROM app.key_generation g JOIN app.device_key d ON d.user_id = g.user_id AND d.generation = g.generation AND d.status = 'active'
   WHERE g.user_id = v_owner AND g.status = 'active' ORDER BY d.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 제출: p_wraps = [{device_key_id, alg, enc(hex), wrapped_dek(hex)}],
--       p_signatures = [{role, signer_name, preview_sha256(hex), storage_key, mime, size_bytes, cipher_bytes, sha256_cipher(hex)}]
CREATE FUNCTION app.sigreq_submit(p_token_hash bytea, p_data_key_id uuid, p_generation int, p_wraps jsonb, p_signatures jsonb)
RETURNS TABLE (claim_status text, signed_roles text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.signature_request%ROWTYPE; c record; w jsonb; s jsonb; v_file uuid; v_roles text[] := '{}'; v_status text;
BEGIN
  r := app.sigreq_lock(p_token_hash);
  IF r.status <> 'opened' OR r.verified_at IS NULL THEN RAISE EXCEPTION 'signing link not verified'; END IF;
  SELECT id, tenant_id, owner_user_id, status::text AS status INTO c FROM app.claim WHERE id = r.claim_id AND deleted_at IS NULL;
  IF c.id IS NULL OR c.status NOT IN ('draft','awaiting_signature') THEN RAISE EXCEPTION 'signing link: claim cannot be signed'; END IF;
  IF jsonb_array_length(p_signatures) < 1 THEN RAISE EXCEPTION 'signing link: no signatures'; END IF;
  INSERT INTO app.data_key (id, tenant_id, owner_user_id, generation, created_by) VALUES (p_data_key_id, c.tenant_id, c.owner_user_id, p_generation, 'customer_link');
  FOR w IN SELECT * FROM jsonb_array_elements(p_wraps) LOOP
    INSERT INTO app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
    VALUES (p_data_key_id, (w->>'device_key_id')::uuid, w->>'alg', decode(w->>'enc', 'hex'), decode(w->>'wrapped_dek', 'hex'));
  END LOOP;
  FOR s IN SELECT * FROM jsonb_array_elements(p_signatures) LOOP
    IF NOT ((s->>'role') = ANY (r.roles::text[])) THEN RAISE EXCEPTION 'signing link: role % not requested', s->>'role'; END IF;
    v_file := gen_random_uuid();
    INSERT INTO app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
    VALUES (v_file, c.tenant_id, c.owner_user_id, 'signature_image', s->>'storage_key', s->>'mime', (s->>'size_bytes')::bigint,
            (s->>'cipher_bytes')::bigint, p_data_key_id, decode(s->>'sha256_cipher', 'hex'));
    INSERT INTO app.signature (tenant_id, claim_id, party_role, signer_name, method, signature_request_id, image_file_id, preview_sha256, signed_at)
    VALUES (c.tenant_id, c.id, (s->>'role')::app.party_role, left(s->>'signer_name', 50), 'untact', r.id, v_file, decode(s->>'preview_sha256', 'hex'), now());
    v_roles := v_roles || (s->>'role');
  END LOOP;
  IF NOT (r.roles::text[] <@ v_roles) THEN RAISE EXCEPTION 'signing link: all requested roles must sign'; END IF;
  UPDATE app.signature_request SET status = 'submitted', submitted_at = now() WHERE id = r.id;
  v_status := c.status;
  IF c.status = 'awaiting_signature' THEN
    UPDATE app.claim SET status = 'signed' WHERE id = c.id;
    v_status := 'signed';
  END IF;
  PERFORM audit.append(c.tenant_id, 'customer_link', NULL, 'sigreq_submit', 'signature_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('roles', to_jsonb(v_roles)));
  PERFORM app.sigreq_public_ctx(NULL);
  RETURN QUERY SELECT v_status, v_roles;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.sigreq_open(bytea), app.sigreq_verify(bytea, date), app.sigreq_recipient_keys(bytea),
  app.sigreq_submit(bytea, uuid, int, jsonb, jsonb) TO bz_app;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
