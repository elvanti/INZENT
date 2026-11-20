-- M9 consent evidence (TASK-044): 동의 기록이 서명·증빙 파일을 근거로 걸 수 있게 하고, 그 근거가 '그 고객 담당자'의 것인지 DB가 확인한다.
-- 0005에서 bz_app INSERT 열 목록에 signature_id가 빠져 있어 대면 서명으로 받은 동의를 앱이 기록할 수 없었다(서명 FK는 0007에서 추가).
-- 규칙(BEFORE INSERT, DEFINER — 호출자 RLS와 무관하게 확인):
--  · signature_id: 무효 표시가 없는 서명이고, 그 서명의 청구 담당자 = 고객 담당자(같은 조직은 복합 FK가 강제)
--  · evidence_file_id: consent_evidence 용도의 살아 있는 파일이고, 파일 소유자 = 고객 담당자
-- '서명 방식은 서명, 종이 업로드는 증빙 파일 필수'는 API가 shared validateConsentRecord로 강제한다(근거 없는 기록은 엔진이 invalid로 판정).
GRANT INSERT (signature_id) ON app.consent_record TO bz_app;

CREATE POLICY internal_read ON app.signature FOR SELECT TO bz_owner USING (true);

CREATE FUNCTION app.consent_record_evidence_check() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT owner_user_id INTO v_owner FROM app.customer WHERE id = NEW.customer_id;
  IF NEW.signature_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.signature s JOIN app.claim c ON c.id = s.claim_id
        WHERE s.id = NEW.signature_id AND s.invalidated_at IS NULL AND c.owner_user_id = v_owner) THEN
    RAISE EXCEPTION 'consent_record: signature is not a live signature of the customer owner';
  END IF;
  IF NEW.evidence_file_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM app.file_object f WHERE f.id = NEW.evidence_file_id AND f.purpose = 'consent_evidence'
          AND f.deleted_at IS NULL AND f.owner_user_id = v_owner) THEN
    RAISE EXCEPTION 'consent_record: evidence file is not a live consent_evidence file of the customer owner';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consent_record_evidence_check BEFORE INSERT ON app.consent_record
  FOR EACH ROW EXECUTE FUNCTION app.consent_record_evidence_check();

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
