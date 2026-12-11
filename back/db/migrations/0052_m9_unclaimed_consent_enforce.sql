-- 미청구 링크 동의 강제(CodeRabbit 리뷰 2026-12-10, elvanti/INZENT#21).
--  1) CODEF 중계(unclaimed_count_call)와 제출(unclaimed_submit)은 고객에게 지금 유효한 동의 5종이 있을 때만 받는다.
--     화면의 동의 단계만으로는 API 를 직접 부르는 것을 막지 못한다.
--  2) 같은 링크에서 이미 동의했어도 지금 5종이 모두 유효할 때만 두 번째 호출을 건너뛴다.
--     링크가 열려 있는 사이 재동의가 필요한 개정이 시행되면 새 기록을 남긴다(0051 은 링크에 기록이 있으면 건너뛰었다).
--  3) 유효 판정: 받은 문서보다 뒤에 시행된 재동의 요구 개정이 하나라도 있으면 무효(그 뒤 개정이 재동의를 요구하지 않아도).
--     shared resolveConsentStatus 와 같은 규칙이다.

-- 고객의 그 유형 최신 동의가 지금 유효한가
CREATE FUNCTION app.unclaimed_consent_granted(p_customer uuid, p_type text, p_current uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT cr.granted AND cr.revoked_at IS NULL AND (cr.expires_at IS NULL OR cr.expires_at > now())
                          AND (cr.consent_document_id = p_current OR NOT EXISTS (
                                SELECT 1 FROM ref.consent_document x
                                 WHERE x.consent_type = d.consent_type AND x.requires_reconsent
                                   AND x.effective_at <= now() AND x.effective_at > d.effective_at))
                     FROM app.consent_record cr JOIN ref.consent_document d ON d.id = cr.consent_document_id
                    WHERE cr.customer_id = p_customer AND d.consent_type::text = p_type AND cr.granted_at <= now()
                    ORDER BY cr.granted_at DESC, cr.created_at DESC, cr.granted ASC
                    LIMIT 1), false)
$$;

-- 지금 쓰이는 5종 모두 유효한가
CREATE FUNCTION app.unclaimed_consent_complete(p_customer uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT count(*) = 5 AND bool_and(app.unclaimed_consent_granted(p_customer, c.consent_type, c.id))
    FROM app.current_customer_consent_documents() c
$$;

CREATE OR REPLACE FUNCTION app.unclaimed_consent_documents(p_token_hash bytea)
RETURNS TABLE (id uuid, consent_type text, version text, body_text text, granted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  RETURN QUERY
    SELECT cur.id, cur.consent_type, cur.version, cur.body_text, app.unclaimed_consent_granted(r.customer_id, cur.consent_type, cur.id)
      FROM app.current_customer_consent_documents() cur
     ORDER BY array_position(ARRAY['collect_use','unique_id','sensitive','third_party','claim_delegation'], cur.consent_type);
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

CREATE OR REPLACE FUNCTION app.unclaimed_consent(p_token_hash bytea, p_document_ids uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_ids uuid[];
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  SELECT array_agg(c.id ORDER BY c.id) INTO v_ids FROM app.current_customer_consent_documents() c;
  IF v_ids IS NULL OR cardinality(v_ids) <> 5 THEN RAISE EXCEPTION 'unclaimed link: consent documents missing'; END IF;
  IF p_document_ids IS NULL OR v_ids IS DISTINCT FROM (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_document_ids) x) THEN
    RAISE EXCEPTION 'unclaimed link: consent documents changed';
  END IF;
  -- 지금 5종이 이미 유효하면(같은 링크 두 번째 호출 등) 아무것도 하지 않는다
  IF app.unclaimed_consent_complete(r.customer_id) THEN
    PERFORM app.sigreq_public_ctx(NULL);
    RETURN;
  END IF;
  INSERT INTO app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, collected_by_user_id, granted_at, unclaimed_request_id)
  SELECT r.tenant_id, r.customer_id, x, true, 'untact_link', r.created_by, now(), r.id FROM unnest(v_ids) x;
  PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_consent', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('documents', to_jsonb(v_ids)));
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 0050 본문 + 동의 검사
CREATE OR REPLACE FUNCTION app.unclaimed_count_call(p_token_hash bytea, p_api text, p_two_way boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_key text; v_n int; v_limit int;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF NOT app.unclaimed_consent_complete(r.customer_id) THEN RAISE EXCEPTION 'unclaimed link: consent required'; END IF;
  IF p_api IS NULL OR p_api NOT IN ('medical','insurance','register') OR p_two_way IS NULL THEN
    RAISE EXCEPTION 'unclaimed link: unknown api';
  END IF;
  v_key := p_api || CASE WHEN p_two_way THEN '_2way' ELSE '' END;
  v_n := COALESCE((r.codef_calls ->> v_key)::int, 0);
  v_limit := CASE WHEN p_two_way THEN 10 ELSE 6 END;
  IF v_n >= v_limit THEN RAISE EXCEPTION 'unclaimed link: call limit reached'; END IF;
  UPDATE app.unclaimed_request SET codef_calls = jsonb_set(codef_calls, ARRAY[v_key], to_jsonb(v_n + 1)) WHERE id = r.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 0049 본문 + 동의 검사
CREATE OR REPLACE FUNCTION app.unclaimed_submit(p_token_hash bytea, p_data_key_id uuid, p_generation int, p_wraps jsonb, p_file jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; w jsonb; v_file uuid := gen_random_uuid();
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF NOT app.unclaimed_consent_complete(r.customer_id) THEN RAISE EXCEPTION 'unclaimed link: consent required'; END IF;
  IF jsonb_typeof(p_wraps) <> 'array' OR jsonb_array_length(p_wraps) < 1 THEN RAISE EXCEPTION 'unclaimed link: no wraps'; END IF;
  INSERT INTO app.data_key (id, tenant_id, owner_user_id, generation, created_by) VALUES (p_data_key_id, r.tenant_id, r.created_by, p_generation, 'customer_link');
  FOR w IN SELECT * FROM jsonb_array_elements(p_wraps) LOOP
    INSERT INTO app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
    VALUES (p_data_key_id, (w->>'device_key_id')::uuid, w->>'alg', decode(w->>'enc', 'hex'), decode(w->>'wrapped_dek', 'hex'));
  END LOOP;
  INSERT INTO app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
  VALUES (v_file, r.tenant_id, r.created_by, 'unclaimed_input', p_file->>'storage_key', p_file->>'mime', (p_file->>'size_bytes')::bigint,
          (p_file->>'cipher_bytes')::bigint, p_data_key_id, decode(p_file->>'sha256_cipher', 'hex'));
  UPDATE app.unclaimed_request SET status = 'submitted', submitted_at = now(), input_file_id = v_file WHERE id = r.id;
  PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_submit', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL, '{}');
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

REVOKE EXECUTE ON FUNCTION app.unclaimed_consent_granted(uuid, text, uuid), app.unclaimed_consent_complete(uuid) FROM PUBLIC;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
