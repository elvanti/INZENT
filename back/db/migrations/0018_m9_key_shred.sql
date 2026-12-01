-- M9 key shred (D-053 T1-2, FN-057, N31 (a)~(d), 0017 재검토 N3): 분실 유예가 끝난 키 세대의 파기 실행 경로.
-- 0017이 선언·유예·취소까지 만들었고, 여기서는 유예 경과 뒤 loss_pending → shredding → shredded를 jobs(bz_jobs)가 부르는
-- DEFINER 함수로 연다. 서버는 개인키·DEK 원문을 본 적이 없으므로 '파기' = 그 세대 기기 래핑본 삭제(crypto-shred) +
-- 못 여는 암호문 정리 + 재입력 표시다. 모든 함수는 재실행해도 결과가 같다(멱등, 배치 단위 커밋).
-- DB가 강제하는 것:
--  · 시작(key_shred_begin): 유예가 끝난 loss_pending만 shredding으로(0017 전이 트리거가 기한을 다시 본다). 같은 트랜잭션에서
--    그 세대 기기 전부 폐기(revoke_reason = generation_shred → 0003 트리거가 래핑본 삭제, 0017 트리거가 세션 폐기),
--    소유자 청구의 열린 비대면 서명 링크 폐기(N31 (c)), 남은 분실 링크 토큰 무효. 이미 shredding이면 그대로 이어서(재개)
--  · 배치(key_shred_batch): shredding 세대의 active DEK를 id 순으로 p_limit개 잠그고, 그 DEK로 암호화된 것을 정리한 뒤 DEK를 shredded로.
--    - 진행 중 청구(draft·awaiting_signature·signed·document_ready, 삭제 안 됨): draft 복귀 + 민감 필드 NULL(서명·문서 무효화·링크 회수는
--      0007·0008 상태 후처리) → 재서명 필요. sending·sent 등 그 뒤 상태는 이력 유지(내용 잠금 그대로), 파일만 열람 불가
--    - 고른 청구의 살아 있는 서명은 상태와 무관하게 무효화(이미 draft인 청구도 재서명 필요, M1) → 그 뒤 획 NULL은 별도 UPDATE
--    - 고객 rrn_enc·medical_note_enc, 당사자 rrn_enc·id_card_enc(draft 청구), 서명 stroke_enc → NULL. 비우는 열만 SET한다(M2: 값이
--      그대로인 열의 0005 가드가 customer_rrn_storage 꺼진 테넌트에서 배치를 막지 않게)
--    - 고객 계좌(account_enc NOT NULL, 0005 가드가 NULL 쓰기를 막는다) → 삭제 표시(deleted_at)
--    - 파일(file_object) → 삭제 표시(deleted_at). 객체 삭제는 잡이 key_shred_objects 목록으로 저장소에서 지우고 purged_at 표시
--    - 재입력 표시(N31 (b) 지연 재수집): 비운 고객·계좌·청구·당사자 필드와 재업로드가 필요한 파일(서명 이미지·썸네일·엑셀·문서 제외).
--      해결할 수 없는 것에는 표시하지 않는다(L2): 삭제된 고객의 필드·계좌, draft로 돌아온 살아 있는 청구에 붙지 않은 청구 첨부
--  · 마무리(key_shred_finish): 그 세대에 active DEK가 0이면 shredded. 객체 삭제는 세대 상태와 따로 재시도된다
--  · 재입력 표시는 잃은 세대가 실제로 shredding일 때만 들어간다(sensitive_reentry_check 교체, N3). 생성 경로는 이 함수뿐이다
--    (0017의 bz_jobs INSERT 회수)
--  · 서명 행 불변(0007)은 유지하되, 파기 경로(bz_owner)가 shredding 세대 DEK로 암호화된 획만 비우는 것을 허용
--  · 첫 기기 등록(0012)은 세대가 모두 shredded면 다음 세대 번호로 다시 할 수 있다(파기 뒤 새 키로 시작). 재시작은 API가 최근 TOTP를 요구하고
--    (반박 검토 H1), 사용자 단위 advisory 잠금으로 동시 재설정을 줄 세운다(L3)
--  · 세션: 선언 때 그 세대 기기에 묶인 세션 폐기(L1, 분실 기기의 세션을 유예 동안 살려 두지 않는다), 파기 시작 때 그 사용자의
--    모든 세션 폐기(H1, 기기에 묶이지 않은 세션이 파기 뒤 새 키 슬롯을 차지하지 못하게). revoke_reason = key_loss
--  · 메일 취소 링크는 발급된 세대가 지금 loss_pending일 때만(0017 Info 방어 보강)
-- 감사(key_shred)는 잡이 배치마다 테넌트 체인에, 시작·완료는 플랫폼 체인에 수치만 남긴다(N31 (d)).

-- ───────── 내부 경로(DEFINER = bz_owner, FORCE RLS) ─────────
-- claim UPDATE(0015 internal_customer_link)·claim/customer/file_object SELECT(internal_read)·signature/signature_request/claim_document
-- (0007·0008)·data_key_wrap DELETE(0003)·key_generation/device_key UPDATE(0017)는 이미 있다
CREATE POLICY internal_key_shred ON app.data_key FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_key_shred ON app.customer FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_key_shred_read ON app.customer_bank_account FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_key_shred ON app.customer_bank_account FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_key_shred_read ON app.claim_party FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_key_shred ON app.claim_party FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_key_shred ON app.file_object FOR UPDATE TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_key_shred_read ON app.sensitive_reentry FOR SELECT TO bz_owner USING (true);
CREATE POLICY internal_key_shred ON app.sensitive_reentry FOR INSERT TO bz_owner WITH CHECK (true);

-- 재입력 표시는 파기 함수만 만든다(0017은 bz_jobs 직접 INSERT를 열어 두었다 — 정합 검사만 있고 대상 선택은 호출자 몫이었다)
REVOKE INSERT ON app.sensitive_reentry FROM bz_jobs;

-- 객체 삭제 대기 목록 조회용(삭제 표시됐지만 저장소에서 아직 안 지운 파일)
CREATE INDEX file_unpurged_dek ON app.file_object(data_key_id) WHERE purged_at IS NULL;

-- ───────── 교체(CREATE OR REPLACE) ─────────
-- N3: 재입력 표시는 잃은 DEK와 맞고(0017 L7) 그 세대가 지금 파기 중일 때만. 살아 있는 키의 고객·필드를 '재입력 필요'로 만들 수 없다.
CREATE OR REPLACE FUNCTION app.sensitive_reentry_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = NEW.lost_data_key_id AND k.tenant_id = NEW.tenant_id
                 AND k.owner_user_id = NEW.owner_user_id AND k.generation = NEW.lost_generation) THEN
    RAISE EXCEPTION 'sensitive_reentry: lost data key does not match tenant/owner/generation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = NEW.owner_user_id AND g.generation = NEW.lost_generation
                 AND g.status = 'shredding') THEN
    RAISE EXCEPTION 'sensitive_reentry: lost generation is not being shredded';
  END IF;
  RETURN NEW;
END $$;

-- 서명 불변(0007) + 파기 예외: bz_owner(파기 함수)가 shredding 세대 DEK로 암호화된 획만 NULL로. 다른 열은 그대로여야 한다.
CREATE OR REPLACE FUNCTION app.signature_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 허용: 청구 무효화 트리거(bz_owner)가 invalidated_at 을 한 번 채우는 것. 파기 잡의 DELETE는 TASK-084에서 정한다.
  IF TG_OP = 'UPDATE' AND current_user = 'bz_owner' AND OLD.invalidated_at IS NULL AND NEW.invalidated_at IS NOT NULL
     AND (to_jsonb(NEW) - 'invalidated_at') = (to_jsonb(OLD) - 'invalidated_at') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND current_user = 'bz_owner' AND OLD.stroke_enc IS NOT NULL AND NEW.stroke_enc IS NULL
     AND (to_jsonb(NEW) - 'stroke_enc') = (to_jsonb(OLD) - 'stroke_enc') THEN
    IF EXISTS (SELECT 1 FROM app.data_key k JOIN app.key_generation g ON g.user_id = k.owner_user_id AND g.generation = k.generation
               WHERE k.id = app.enc_dek_id(OLD.stroke_enc) AND g.status = 'shredding') THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'signature is immutable';
END $$;

-- 첫 기기(0012) + 파기 뒤 재시작: 세대가 하나도 없거나 모두 shredded면 다음 번호 세대 + active 기기 1. 그 밖에는 0012와 같다.
CREATE OR REPLACE FUNCTION app.device_first_setup(p_public_key bytea, p_alg text, p_platform text, p_label text, p_storage_persisted boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid := app.current_user_id(); v_id uuid := gen_random_uuid(); v_gen int;
BEGIN
  IF v_user IS NULL OR app.current_tenant() IS NOT NULL THEN RAISE EXCEPTION 'device setup requires user context only'; END IF;
  IF p_alg IS DISTINCT FROM 'hpke-p256-sha256-aes256gcm' OR octet_length(p_public_key) <> 65 OR get_byte(p_public_key, 0) <> 4 THEN
    RAISE EXCEPTION 'device setup: unsupported public key';
  END IF;
  -- 동시 재설정 두 건이 같은 다음 번호를 보고 23505로 부딪히지 않게 사용자 단위로 줄 세운다(L3)
  PERFORM pg_advisory_xact_lock(hashtextextended('bz:device-first-setup:' || v_user::text, 0));
  IF EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = v_user AND g.status <> 'shredded') THEN
    RAISE EXCEPTION 'device setup: keys already set up (add devices through approval)';
  END IF;
  SELECT COALESCE(max(g.generation), 0) + 1 INTO v_gen FROM app.key_generation g WHERE g.user_id = v_user;
  INSERT INTO app.key_generation (user_id, generation) VALUES (v_user, v_gen);
  INSERT INTO app.device_key (id, user_id, generation, alg, public_key, public_key_sha256, platform, label, status, approved_at, storage_persisted)
  VALUES (v_id, v_user, v_gen, p_alg, p_public_key, sha256(p_public_key), p_platform, left(p_label, 50), 'active', now(), p_storage_persisted);
  RETURN v_id;
END $$;

-- 선언(0017) + L1: 그 세대 기기에 묶인 세션 폐기. 기기·래핑본은 남으므로 취소하면 다시 로그인해 쓴다. 나머지는 0017과 같다.
CREATE OR REPLACE FUNCTION app.key_loss_declare(p_token_hash bytea, p_cancel_token_hash bytea)
RETURNS TABLE (user_id uuid, cooldown_until timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.key_loss_token%ROWTYPE; v_until timestamptz := now() + interval '24 hours';
BEGIN
  PERFORM app.auth_assert_no_context();
  IF octet_length(p_cancel_token_hash) IS DISTINCT FROM 32 THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  UPDATE app.key_loss_token k SET used_at = now()
   WHERE k.token_hash = p_token_hash AND k.purpose = 'declare' AND k.used_at IS NULL AND k.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  UPDATE app.key_generation g SET status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = v_until
   WHERE g.user_id = t.user_id AND g.generation = t.generation AND g.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  INSERT INTO app.key_loss_token (user_id, generation, purpose, token_hash, expires_at)
  VALUES (t.user_id, t.generation, 'cancel', p_cancel_token_hash, v_until);
  -- 진행 중이던 기기 등록은 취소(정리 트리거가 pending 기기·부분 래핑본을 폐기). 취소해도 되살리지 않는다
  UPDATE app.device_enrollment e SET status = 'cancelled', completed_at = now()
   WHERE e.user_id = t.user_id AND e.status IN ('pending','code_verified','rewrapping');
  UPDATE app.auth_session s SET revoked_at = now(), revoke_reason = 'key_loss'
    FROM app.device_key d
   WHERE d.id = s.device_key_id AND d.user_id = t.user_id AND d.generation = t.generation AND s.revoked_at IS NULL;
  RETURN QUERY SELECT t.user_id, v_until;
END $$;

-- 메일 취소(0017) + 토큰이 발급된 세대가 지금 loss_pending인지 대조(0017 Info: key_loss_cancel_for는 세대를 보지 않는다)
CREATE OR REPLACE FUNCTION app.key_loss_cancel_by_token(p_token_hash bytea) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE t app.key_loss_token%ROWTYPE;
BEGIN
  PERFORM app.auth_assert_no_context();
  UPDATE app.key_loss_token k SET used_at = now()
   WHERE k.token_hash = p_token_hash AND k.purpose = 'cancel' AND k.used_at IS NULL AND k.expires_at > now()
  RETURNING * INTO t;
  IF t.id IS NULL THEN RAISE EXCEPTION 'key loss not accepted'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.key_generation g WHERE g.user_id = t.user_id AND g.generation = t.generation
                 AND g.status = 'loss_pending') THEN
    RAISE EXCEPTION 'key loss: nothing to cancel';
  END IF;
  PERFORM app.key_loss_cancel_for(t.user_id);
  RETURN t.user_id;
END $$;

-- ───────── 파기 함수(jobs: bz_jobs) ─────────
-- 할 일: 유예가 끝난 loss_pending과 중단된 shredding 세대
CREATE FUNCTION app.key_shred_due(p_limit int)
RETURNS TABLE (user_id uuid, generation int, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT g.user_id, g.generation, g.status FROM app.key_generation g
   WHERE g.status = 'shredding' OR (g.status = 'loss_pending' AND g.loss_cooldown_until <= now())
   ORDER BY g.loss_cooldown_until, g.id
   LIMIT least(greatest(COALESCE(p_limit, 50), 1), 500)
$$;

-- 시작(또는 재개). 취소돼 active로 돌아간 세대는 건드리지 않고 'active'를 돌려준다.
CREATE FUNCTION app.key_shred_begin(p_user uuid, p_generation int)
RETURNS TABLE (key_generation_id uuid, status text, started boolean, devices int, links int, sessions int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE g app.key_generation%ROWTYPE; v_dev int := 0; v_links int := 0; v_sess int := 0;
BEGIN
  SELECT * INTO g FROM app.key_generation x WHERE x.user_id = p_user AND x.generation = p_generation FOR UPDATE;
  IF g.id IS NULL THEN RAISE EXCEPTION 'key shred: generation not found'; END IF;
  IF g.status <> 'loss_pending' THEN
    RETURN QUERY SELECT g.id, g.status, false, 0, 0, 0;
    RETURN;
  END IF;
  UPDATE app.key_generation SET status = 'shredding' WHERE id = g.id;   -- 유예 경과는 0017 전이 트리거가 다시 본다
  UPDATE app.device_key SET status = 'revoked', revoked_at = now(), revoke_reason = 'generation_shred'
   WHERE device_key.user_id = p_user AND device_key.generation = p_generation AND device_key.status IN ('pending','active');
  GET DIAGNOSTICS v_dev = ROW_COUNT;
  -- N31 (c): 그 세대에 묶인 비대면 서명 링크 = 소유자 청구의 열린 링크(링크는 소유자 세대가 active일 때만 발급된다, 0017 가드)
  UPDATE app.signature_request r SET status = 'revoked' FROM app.claim c
   WHERE c.id = r.claim_id AND c.owner_user_id = p_user AND r.status IN ('pending','opened');
  GET DIAGNOSTICS v_links = ROW_COUNT;
  UPDATE app.key_loss_token SET used_at = now() WHERE key_loss_token.user_id = p_user AND used_at IS NULL;
  -- H1: 기기에 묶이지 않은 세션까지 전부 폐기(다시 로그인하면 TOTP를 거친다). 파기 뒤 재시작은 최근 TOTP 세션만
  UPDATE app.auth_session s SET revoked_at = now(), revoke_reason = 'key_loss' WHERE s.user_id = p_user AND s.revoked_at IS NULL;
  GET DIAGNOSTICS v_sess = ROW_COUNT;
  RETURN QUERY SELECT g.id, 'shredding'::text, true, v_dev, v_links, v_sess;
END $$;

-- 배치: shredding 세대의 active DEK p_limit개를 정리하고 shredded로. 테넌트별 수치만 돌려준다(감사 meta용, 개인정보 없음).
--  data_keys = 파기한 DEK, records = 비우거나 삭제 표시한 민감 값(필드·계좌), claims = draft로 되돌린 청구,
--  files = 삭제 표시한 파일, reentries = 새 재입력 표시
CREATE FUNCTION app.key_shred_batch(p_user uuid, p_generation int, p_limit int)
RETURNS TABLE (tenant_id uuid, data_keys int, records int, claims int, files int, reentries int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_deks uuid[]; v_tenants uuid[];
  t_dek uuid[] := '{}'; t_rec uuid[] := '{}'; t_claim uuid[] := '{}'; t_file uuid[] := '{}'; t_re uuid[] := '{}';
  r record; p record; n int;
BEGIN
  PERFORM 1 FROM app.key_generation g WHERE g.user_id = p_user AND g.generation = p_generation AND g.status = 'shredding' FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'key shred: generation is not shredding'; END IF;
  SELECT array_agg(s.id ORDER BY s.id), array_agg(DISTINCT s.tenant_id) INTO v_deks, v_tenants FROM (
    SELECT k.id, k.tenant_id FROM app.data_key k
     WHERE k.owner_user_id = p_user AND k.generation = p_generation AND k.status = 'active'
     ORDER BY k.id LIMIT least(greatest(COALESCE(p_limit, 100), 1), 1000) FOR UPDATE) s;
  IF v_deks IS NULL THEN RETURN; END IF;

  -- 진행 중 청구: 살아 있는 서명 무효화(이미 draft여도, M1) → draft 복귀(상태 후처리 0007·0008이 링크 회수·문서 무효화)
  --  → 비우는 열만 NULL(M2). 각 UPDATE가 한 가지 열만 바꿔 트리거 예외·가드를 따로 통과한다
  FOR r IN SELECT c.id, c.tenant_id, c.status, app.enc_dek_id(c.values_enc) v_dek, app.enc_dek_id(c.account_enc) a_dek
             FROM app.claim c
            WHERE c.tenant_id = ANY(v_tenants) AND c.deleted_at IS NULL
              AND c.status IN ('draft','awaiting_signature','signed','document_ready')
              AND (app.enc_dek_id(c.values_enc) = ANY(v_deks) OR app.enc_dek_id(c.account_enc) = ANY(v_deks)
                   OR EXISTS (SELECT 1 FROM app.claim_party x WHERE x.claim_id = c.id
                              AND (app.enc_dek_id(x.rrn_enc) = ANY(v_deks) OR app.enc_dek_id(x.id_card_enc) = ANY(v_deks)))
                   OR EXISTS (SELECT 1 FROM app.claim_attachment x JOIN app.file_object f ON f.id = x.file_id
                              WHERE x.claim_id = c.id AND x.deleted_at IS NULL AND f.data_key_id = ANY(v_deks))
                   OR EXISTS (SELECT 1 FROM app.signature x LEFT JOIN app.file_object f ON f.id = x.image_file_id
                              WHERE x.claim_id = c.id AND x.invalidated_at IS NULL
                                AND (f.data_key_id = ANY(v_deks) OR app.enc_dek_id(x.stroke_enc) = ANY(v_deks)))
                   OR EXISTS (SELECT 1 FROM app.claim_document d JOIN app.claim_target t ON t.id = d.claim_target_id
                              JOIN app.file_object f ON f.id = d.file_id
                              WHERE t.claim_id = c.id AND d.invalidated_at IS NULL AND f.data_key_id = ANY(v_deks)))
            ORDER BY c.id FOR UPDATE OF c LOOP
    UPDATE app.signature SET invalidated_at = now() WHERE claim_id = r.id AND invalidated_at IS NULL;
    IF r.status <> 'draft' THEN
      UPDATE app.claim SET status = 'draft' WHERE id = r.id;
      t_claim := t_claim || r.tenant_id;
    END IF;
    IF r.v_dek = ANY(v_deks) THEN
      UPDATE app.claim SET values_enc = NULL WHERE id = r.id;
      t_rec := t_rec || r.tenant_id;
      INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
      VALUES (r.tenant_id, p_user, 'claim', r.id, 'values_enc', r.v_dek, p_generation) ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
    END IF;
    IF r.a_dek = ANY(v_deks) THEN
      UPDATE app.claim SET account_enc = NULL WHERE id = r.id;
      t_rec := t_rec || r.tenant_id;
      INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
      VALUES (r.tenant_id, p_user, 'claim', r.id, 'account_enc', r.a_dek, p_generation) ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
    END IF;
    -- 당사자(이제 draft라 0007 자식 행 가드를 통과한다)
    FOR p IN SELECT x.id, app.enc_dek_id(x.rrn_enc) r_dek, app.enc_dek_id(x.id_card_enc) i_dek FROM app.claim_party x
              WHERE x.claim_id = r.id AND (app.enc_dek_id(x.rrn_enc) = ANY(v_deks) OR app.enc_dek_id(x.id_card_enc) = ANY(v_deks))
              ORDER BY x.id LOOP
      IF p.r_dek = ANY(v_deks) THEN
        UPDATE app.claim_party SET rrn_enc = NULL WHERE id = p.id;
        t_rec := t_rec || r.tenant_id;
        INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
        VALUES (r.tenant_id, p_user, 'claim_party', p.id, 'rrn_enc', p.r_dek, p_generation) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
      END IF;
      IF p.i_dek = ANY(v_deks) THEN
        UPDATE app.claim_party SET id_card_enc = NULL WHERE id = p.id;
        t_rec := t_rec || r.tenant_id;
        INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
        VALUES (r.tenant_id, p_user, 'claim_party', p.id, 'id_card_enc', p.i_dek, p_generation) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- 고객 민감 필드(삭제된 고객은 비우기만, 재입력 표시 없음)
  FOR r IN SELECT c.id, c.tenant_id, c.deleted_at, app.enc_dek_id(c.rrn_enc) r_dek, app.enc_dek_id(c.medical_note_enc) m_dek
             FROM app.customer c
            WHERE c.tenant_id = ANY(v_tenants)
              AND (app.enc_dek_id(c.rrn_enc) = ANY(v_deks) OR app.enc_dek_id(c.medical_note_enc) = ANY(v_deks))
            ORDER BY c.id FOR UPDATE LOOP
    IF r.r_dek = ANY(v_deks) THEN
      UPDATE app.customer SET rrn_enc = NULL WHERE id = r.id;
      t_rec := t_rec || r.tenant_id;
      IF r.deleted_at IS NULL THEN
        INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
        VALUES (r.tenant_id, p_user, 'customer', r.id, 'rrn_enc', r.r_dek, p_generation) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
      END IF;
    END IF;
    IF r.m_dek = ANY(v_deks) THEN
      UPDATE app.customer SET medical_note_enc = NULL WHERE id = r.id;
      t_rec := t_rec || r.tenant_id;
      IF r.deleted_at IS NULL THEN
        INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
        VALUES (r.tenant_id, p_user, 'customer', r.id, 'medical_note_enc', r.m_dek, p_generation) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
      END IF;
    END IF;
  END LOOP;

  -- 고객 계좌: account_enc는 NOT NULL이고 0005 가드가 NULL 쓰기를 막으므로 삭제 표시(암호문은 래핑본이 없어 못 연다)
  FOR r IN SELECT b.id, b.tenant_id, app.enc_dek_id(b.account_enc) a_dek, c.deleted_at AS customer_deleted
             FROM app.customer_bank_account b JOIN app.customer c ON c.id = b.customer_id
            WHERE b.tenant_id = ANY(v_tenants) AND b.deleted_at IS NULL AND app.enc_dek_id(b.account_enc) = ANY(v_deks)
            ORDER BY b.id FOR UPDATE OF b LOOP
    UPDATE app.customer_bank_account SET deleted_at = now() WHERE id = r.id;
    t_rec := t_rec || r.tenant_id;
    IF r.customer_deleted IS NULL THEN
      INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
      VALUES (r.tenant_id, p_user, 'customer_bank_account', r.id, 'account_enc', r.a_dek, p_generation) ON CONFLICT DO NOTHING;
      GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
    END IF;
  END LOOP;

  -- 서명 획(무효화 여부와 무관, 증거의 나머지 열은 그대로 — signature_immutable 파기 예외)
  FOR r IN SELECT s.id, s.tenant_id FROM app.signature s
            WHERE s.tenant_id = ANY(v_tenants) AND app.enc_dek_id(s.stroke_enc) = ANY(v_deks) ORDER BY s.id FOR UPDATE LOOP
    UPDATE app.signature SET stroke_enc = NULL WHERE id = r.id;
    t_rec := t_rec || r.tenant_id;
  END LOOP;

  -- 파일: 삭제 표시(보낸 청구의 문서는 이력은 남고 열람 불가). 재업로드가 필요한 용도만 재입력 표시
  FOR r IN SELECT f.id, f.tenant_id, f.data_key_id, f.purpose, f.deleted_at FROM app.file_object f
            WHERE f.tenant_id = ANY(v_tenants) AND f.data_key_id = ANY(v_deks) ORDER BY f.id FOR UPDATE LOOP
    IF r.deleted_at IS NULL THEN
      UPDATE app.file_object SET deleted_at = now() WHERE id = r.id;
      t_file := t_file || r.tenant_id;
      -- 청구 첨부는 draft로 돌아온 살아 있는 청구에 붙어 있을 때만(보낸·삭제된 청구는 내용이 잠겨 해결할 수 없다, L2)
      IF r.purpose IN ('policy_certificate','consent_evidence','id_card')
         OR (r.purpose = 'claim_attachment' AND EXISTS (
               SELECT 1 FROM app.claim_attachment x JOIN app.claim c ON c.id = x.claim_id
                WHERE x.file_id = r.id AND x.deleted_at IS NULL AND c.deleted_at IS NULL AND c.status = 'draft')) THEN
        INSERT INTO app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
        VALUES (r.tenant_id, p_user, 'file_object', r.id, 'content', r.data_key_id, p_generation) ON CONFLICT DO NOTHING;
        GET DIAGNOSTICS n = ROW_COUNT; IF n > 0 THEN t_re := t_re || r.tenant_id; END IF;
      END IF;
    END IF;
  END LOOP;

  -- 남은 래핑본(기기 폐기로 이미 지워졌어야 한다)과 DEK 상태
  DELETE FROM app.data_key_wrap w WHERE w.data_key_id = ANY(v_deks);
  UPDATE app.data_key k SET status = 'shredded', shredded_at = now() WHERE k.id = ANY(v_deks);
  SELECT t_dek || array_agg(k.tenant_id) INTO t_dek FROM app.data_key k WHERE k.id = ANY(v_deks);

  RETURN QUERY
    SELECT x.tid,
           (SELECT count(*) FROM unnest(t_dek) a WHERE a = x.tid)::int,
           (SELECT count(*) FROM unnest(t_rec) a WHERE a = x.tid)::int,
           (SELECT count(*) FROM unnest(t_claim) a WHERE a = x.tid)::int,
           (SELECT count(*) FROM unnest(t_file) a WHERE a = x.tid)::int,
           (SELECT count(*) FROM unnest(t_re) a WHERE a = x.tid)::int
      FROM unnest(v_tenants) x(tid) ORDER BY x.tid;
END $$;

-- 마무리: active DEK가 남지 않았으면 shredded. changed = 이번 호출이 바꿨는지(감사는 바꾼 호출만 남긴다)
CREATE FUNCTION app.key_shred_finish(p_user uuid, p_generation int)
RETURNS TABLE (status text, changed boolean, data_keys int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE g app.key_generation%ROWTYPE; v_n int;
BEGIN
  SELECT * INTO g FROM app.key_generation x WHERE x.user_id = p_user AND x.generation = p_generation FOR UPDATE;
  IF g.id IS NULL THEN RAISE EXCEPTION 'key shred: generation not found'; END IF;
  SELECT count(*) INTO v_n FROM app.data_key k WHERE k.owner_user_id = p_user AND k.generation = p_generation AND k.status = 'shredded';
  IF g.status = 'shredding' AND NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.owner_user_id = p_user
                                             AND k.generation = p_generation AND k.status = 'active') THEN
    UPDATE app.key_generation SET status = 'shredded', shredded_at = now() WHERE id = g.id;
    RETURN QUERY SELECT 'shredded'::text, true, v_n;
    RETURN;
  END IF;
  RETURN QUERY SELECT g.status, false, v_n;
END $$;

-- 객체 저장소에서 지울 파일(파기된 DEK의 파일 중 아직 purged_at 없는 것). 저장소 키는 서버가 만든 무작위 경로다
CREATE FUNCTION app.key_shred_objects(p_limit int)
RETURNS TABLE (file_id uuid, tenant_id uuid, storage_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT f.id, f.tenant_id, f.storage_key FROM app.file_object f JOIN app.data_key k ON k.id = f.data_key_id
   WHERE f.purged_at IS NULL AND k.status = 'shredded'
   ORDER BY f.id LIMIT least(greatest(COALESCE(p_limit, 100), 1), 1000)
$$;

-- 저장소에서 지운 뒤 표시(파기된 DEK의 파일만 — 살아 있는 파일을 purged로 만들 수 없다). 이미 표시됐으면 false
CREATE FUNCTION app.key_shred_object_purged(p_file uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  UPDATE app.file_object f SET purged_at = now(), deleted_at = COALESCE(f.deleted_at, now())
    FROM app.data_key k
   WHERE f.id = p_file AND k.id = f.data_key_id AND k.status = 'shredded' AND f.purged_at IS NULL;
  RETURN FOUND;
END $$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  app.key_shred_due(int), app.key_shred_begin(uuid, int), app.key_shred_batch(uuid, int, int),
  app.key_shred_finish(uuid, int), app.key_shred_objects(int), app.key_shred_object_purged(uuid)
  TO bz_jobs;

-- ───────── 소유자 = bz_owner (0017과 같은 블록) ─────────
DO $$
DECLARE o record;
BEGIN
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
END $$;
