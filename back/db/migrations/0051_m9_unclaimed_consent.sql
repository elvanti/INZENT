-- 미청구 조회 링크에서 고객 동의서 5종을 한 번에 받는다(2026-12-09 결정).
-- 고객은 생년월일 확인 뒤 지금 쓰이는 동의서 5종(수집·이용, 고유식별, 민감, 제3자 제공, 청구 위임)에 동의하고 조회로 넘어간다.
-- 근거는 서명·종이 대신 그 링크(확인 통과한 링크 id)다: consent_record.unclaimed_request_id, method = untact_link.
-- DB가 강제하는 것:
--  · 확인 통과한 열린 링크만, 고객이 본 문서 id 묶음이 지금 쓰이는 5종과 정확히 같을 때만 기록한다(그사이 개정되면 거부)
--  · 수집자 = 링크 발급자, 동의 시각 = 지금. 같은 링크로 두 번 부르면 두 번째는 아무것도 하지 않는다
--  · unclaimed_request_id 는 DEFINER 함수만 쓴다(bz_app 칼럼 GRANT 없음). 가리키는 링크는 같은 고객·같은 발급자·확인 통과여야 한다
-- 이미 유효한 동의가 있는 고객은 다른 링크에서 다시 묻지 않는다(unclaimed_consent_documents 의 granted).

INSERT INTO audit.action_code (code) VALUES ('unclaimed_consent');

ALTER TABLE app.consent_record ADD COLUMN unclaimed_request_id uuid REFERENCES app.unclaimed_request(id);
ALTER TABLE app.consent_record ADD CONSTRAINT consent_record_link_method
  CHECK (unclaimed_request_id IS NULL OR method = 'untact_link');

-- 0040 본문 + 링크 근거 검사
CREATE OR REPLACE FUNCTION app.consent_record_evidence_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT owner_user_id INTO v_owner FROM app.customer WHERE id = NEW.customer_id;
  IF NEW.signature_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.signature s JOIN app.claim c ON c.id = s.claim_id
        WHERE s.id = NEW.signature_id AND s.invalidated_at IS NULL AND c.owner_user_id = v_owner
          AND NEW.consent_document_id = ANY (s.consent_document_ids)
          AND (EXISTS (SELECT 1 FROM app.claim_party p
                         LEFT JOIN app.claim_party q ON q.claim_id = p.claim_id AND q.role = p.same_as_role
                        WHERE p.claim_id = c.id AND p.role = s.party_role
                          AND COALESCE(p.customer_id, q.customer_id) = NEW.customer_id)
            OR (s.party_role = 'insured' AND c.insured_customer_id = NEW.customer_id
                AND NOT EXISTS (SELECT 1 FROM app.claim_party p WHERE p.claim_id = c.id AND p.role = 'insured')))) THEN
    RAISE EXCEPTION 'consent_record: signature is not a live signature of this customer for this consent document';
  END IF;
  IF NEW.evidence_file_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.file_object f WHERE f.id = NEW.evidence_file_id AND f.purpose = 'consent_evidence'
          AND f.deleted_at IS NULL AND f.owner_user_id = v_owner) THEN
    RAISE EXCEPTION 'consent_record: evidence file is not a live consent_evidence file of the customer owner';
  END IF;
  IF NEW.unclaimed_request_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.unclaimed_request u
        WHERE u.id = NEW.unclaimed_request_id AND u.customer_id = NEW.customer_id
          AND u.created_by = NEW.collected_by_user_id AND u.verified_at IS NOT NULL) THEN
    RAISE EXCEPTION 'consent_record: link is not a verified link of this customer from the collector';
  END IF;
  RETURN NEW;
END $$;

-- 고객 동의서 5종의 지금 쓰이는 버전(효력 발생·미은퇴 중 시행이 가장 늦은 것). shared currentConsentDocument 와 같은 규칙
CREATE FUNCTION app.current_customer_consent_documents()
RETURNS TABLE (id uuid, consent_type text, version text, body_text text, requires_reconsent boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT DISTINCT ON (d.consent_type) d.id, d.consent_type::text, d.version, d.body_text, d.requires_reconsent
    FROM ref.consent_document d
   WHERE d.consent_type::text IN ('collect_use','unique_id','sensitive','third_party','claim_delegation')
     AND d.effective_at <= now() AND (d.retired_at IS NULL OR d.retired_at > now())
   ORDER BY d.consent_type, d.effective_at DESC
$$;

-- 확인 통과한 링크: 지금 동의서 5종과, 그 고객에게 이미 유효한 동의가 있는지(granted).
-- 유효 = 그 유형의 최신 기록이 동의·미철회·미만료이고, 지금 버전이거나 지금 버전이 재동의를 요구하지 않음
CREATE FUNCTION app.unclaimed_consent_documents(p_token_hash bytea)
RETURNS TABLE (id uuid, consent_type text, version text, body_text text, granted boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE;
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  RETURN QUERY
    SELECT cur.id, cur.consent_type, cur.version, cur.body_text,
           COALESCE((SELECT cr.granted AND cr.revoked_at IS NULL AND (cr.expires_at IS NULL OR cr.expires_at > now())
                            AND (cr.consent_document_id = cur.id OR NOT cur.requires_reconsent)
                       FROM app.consent_record cr JOIN ref.consent_document d ON d.id = cr.consent_document_id
                      WHERE cr.customer_id = r.customer_id AND d.consent_type::text = cur.consent_type
                        AND cr.granted_at <= now()
                      ORDER BY cr.granted_at DESC, cr.created_at DESC, cr.granted ASC
                      LIMIT 1), false)
      FROM app.current_customer_consent_documents() cur
     ORDER BY array_position(ARRAY['collect_use','unique_id','sensitive','third_party','claim_delegation'], cur.consent_type);
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 동의 기록: 고객이 본 문서 id 가 지금 쓰이는 5종과 같아야 한다. 같은 링크 두 번째 호출은 아무것도 하지 않는다
CREATE FUNCTION app.unclaimed_consent(p_token_hash bytea, p_document_ids uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; v_ids uuid[];
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF EXISTS (SELECT 1 FROM app.consent_record cr WHERE cr.unclaimed_request_id = r.id) THEN
    PERFORM app.sigreq_public_ctx(NULL);
    RETURN;
  END IF;
  SELECT array_agg(c.id ORDER BY c.id) INTO v_ids FROM app.current_customer_consent_documents() c;
  IF v_ids IS NULL OR cardinality(v_ids) <> 5 THEN RAISE EXCEPTION 'unclaimed link: consent documents missing'; END IF;
  IF p_document_ids IS NULL OR v_ids IS DISTINCT FROM (SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_document_ids) x) THEN
    RAISE EXCEPTION 'unclaimed link: consent documents changed';
  END IF;
  INSERT INTO app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, collected_by_user_id, granted_at, unclaimed_request_id)
  SELECT r.tenant_id, r.customer_id, x, true, 'untact_link', r.created_by, now(), r.id FROM unnest(v_ids) x;
  PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_consent', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('documents', to_jsonb(v_ids)));
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

REVOKE EXECUTE ON FUNCTION app.current_customer_consent_documents(), app.unclaimed_consent_documents(bytea),
  app.unclaimed_consent(bytea, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unclaimed_consent_documents(bytea), app.unclaimed_consent(bytea, uuid[]) TO bz_app;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
