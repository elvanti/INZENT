-- 서명 링크의 제출 함수와 일반 상태 변경이 모두 거친다. 서명자를 확인할 수 없는 이전 링크도 여기서 막는다.
-- 양식의 조건식은 API가 공용 엔진으로 평가한다. DB는 고정 필수 역할과 친권 행사에 따른 역할을 다시 확인한다.
CREATE FUNCTION app.check_claim_signatures() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  party jsonb;
  who text;
  signer text;
  image uuid;
  images uuid[] := '{}';
  signers text[] := '{}';
BEGIN
  FOR party IN SELECT jsonb_array_elements(t.schema->'parties') FROM ref.claim_template t WHERE t.id = NEW.template_id
  LOOP
    who := party->>'role';
    CONTINUE WHEN (party->>'signature') IS DISTINCT FROM 'true';
    CONTINUE WHEN NOT (coalesce(party->>'required' = 'true',false) OR
      (who IN ('guardian_father','guardian_mother') AND
        (coalesce(NEW.values->>'guardian_mode' = 'joint',false)
         OR coalesce(who = 'guardian_' || (NEW.values->>'guardian_single_relation'),false))));
    SELECT p.same_as_role::text INTO signer FROM app.claim_party p WHERE p.claim_id = NEW.id AND p.role::text = who;
    IF NOT FOUND AND who = 'beneficiary' AND NEW.values->>'beneficiary_relation' = 'self'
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
CREATE TRIGGER claim_verify_signatures BEFORE UPDATE OF status ON app.claim
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('signed','document_ready'))
  EXECUTE FUNCTION app.check_claim_signatures();
