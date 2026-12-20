-- 서명 완료·링크 발급 전 최종 검사 보강(2026-12-20 리뷰 재확인).
-- ① 대상 보험사 없이 서명 대기·완료로 가지 않는다. 그 상태에서는 대상을 고칠 수 없어 청구가 멈춘다.
-- ② 피보험 고객 생년월일·사고일로 미성년이면 친권 행사(guardian_mode)를 정해야 완료된다(API 값만 믿지 않는다).
-- ③ 수익자 행을 별도 사람으로 저장했으면 수익자 관계가 본인(self)으로 남은 채 완료되지 않는다.

CREATE FUNCTION app.check_claim_targets() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.claim_target t WHERE t.claim_id = NEW.id AND t.status <> 'canceled') THEN
    RAISE EXCEPTION '청구할 보험사가 없습니다.' USING ERRCODE = 'BZT01';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION app.check_claim_targets() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.check_claim_targets() FROM PUBLIC;
CREATE TRIGGER claim_verify_targets BEFORE UPDATE OF status ON app.claim
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('awaiting_signature','signed','document_ready'))
  EXECUTE FUNCTION app.check_claim_targets();

CREATE OR REPLACE FUNCTION app.check_claim_signatures() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  party jsonb;
  who text;
  signer text;
  found_row boolean;
  p_customer uuid;
  p_name text;
  image uuid;
  images uuid[] := '{}';
  signers text[] := '{}';
  birth date;
BEGIN
  -- ② 양식에 보호자 당사자가 있을 때만(친권 칸이 없는 양식은 보지 않는다). 만 19세 미만(민법 제4조), 사고일이 없으면 한국 날짜 오늘
  IF NEW.values->>'guardian_mode' IS NULL AND EXISTS (
       SELECT 1 FROM ref.claim_template t, jsonb_array_elements(t.schema->'parties') p
        WHERE t.id = NEW.template_id AND p->>'role' IN ('guardian_father','guardian_mother')) THEN
    SELECT cu.birth_date INTO birth FROM app.customer cu WHERE cu.id = NEW.insured_customer_id;
    IF birth IS NOT NULL AND birth <= coalesce(NEW.accident_date, (now() AT TIME ZONE 'Asia/Seoul')::date)
       AND extract(year FROM age(coalesce(NEW.accident_date, (now() AT TIME ZONE 'Asia/Seoul')::date), birth)) < 19 THEN
      RAISE EXCEPTION '미성년 피보험자는 친권 행사를 정해야 합니다.' USING ERRCODE = 'BZS03';
    END IF;
  END IF;

  -- ③ 수익자 행이 피보험자와 다른 사람(동일 지정 없음)인데 관계가 본인
  IF NEW.values->>'beneficiary_relation' = 'self' THEN
    SELECT p.customer_id, p.name INTO p_customer, p_name FROM app.claim_party p
      WHERE p.claim_id = NEW.id AND p.role = 'beneficiary' AND p.same_as_role IS NULL;
    IF FOUND AND ((p_customer IS NOT NULL AND p_customer IS DISTINCT FROM NEW.insured_customer_id)
                  OR (p_customer IS NULL AND p_name IS DISTINCT FROM NEW.insured_name)) THEN
      RAISE EXCEPTION '별도 수익자의 관계가 본인입니다.' USING ERRCODE = 'BZS02';
    END IF;
  END IF;

  FOR party IN SELECT jsonb_array_elements(t.schema->'parties') FROM ref.claim_template t WHERE t.id = NEW.template_id
  LOOP
    who := party->>'role';
    CONTINUE WHEN (party->>'signature') IS DISTINCT FROM 'true';
    CONTINUE WHEN NOT (coalesce(party->>'required' = 'true',false) OR
      (who IN ('guardian_father','guardian_mother') AND
        (coalesce(NEW.values->>'guardian_mode' = 'joint',false)
         OR coalesce(who = 'guardian_' || (NEW.values->>'guardian_single_relation'),false))));
    SELECT p.same_as_role::text INTO signer FROM app.claim_party p WHERE p.claim_id = NEW.id AND p.role::text = who;
    found_row := FOUND;
    IF NOT found_row AND who = 'beneficiary' AND NEW.values->>'beneficiary_relation' = 'self'
       AND (party->'same_as') ? 'insured' THEN
      signer := 'insured';
    END IF;
    IF signer IS NOT NULL AND (NOT coalesce((party->'same_as') ? signer,false) OR
       (who = 'beneficiary' AND signer = 'insured' AND NEW.values->>'beneficiary_relation' <> 'self')) THEN
      RAISE EXCEPTION '청구 당사자 동일 지정이 맞지 않습니다.' USING ERRCODE = 'BZS01';
    END IF;
    signer := coalesce(signer,who);
    CONTINUE WHEN signer = ANY(signers);
    SELECT s.image_file_id INTO image FROM app.signature s
      WHERE s.claim_id = NEW.id AND s.party_role::text = signer
        AND s.method = NEW.sign_mode AND s.invalidated_at IS NULL;
    IF NOT FOUND OR image = ANY(images) OR (NEW.sign_mode = 'untact' AND signer <> 'insured') THEN
      RAISE EXCEPTION '필수 당사자의 서명이 필요합니다.' USING ERRCODE = 'BZS01';
    END IF;
    signers := array_append(signers,signer);
    images := array_append(images,image);
  END LOOP;
  RETURN NEW;
END $$;
ALTER FUNCTION app.check_claim_signatures() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.check_claim_signatures() FROM PUBLIC;
