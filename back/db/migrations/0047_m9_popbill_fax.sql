-- M9 팝빌 팩스 전송(N19 결정 2026-12-04). 흐름:
--  · API(bz_app)가 queued 기록을 만들고 커밋 → 브라우저가 복호화해 보낸 PDF를 저장 없이 팝빌에 넘긴다 → 접수 번호와 함께 sending,
--    팝빌이 거절하면 queued → failed(새 전이: 받지 않았음이 확실하므로 재시도 가능한 failed 로 둔다)
--  · 결과 확인(bz_jobs)이 팝빌에 묻고 sending → delivered|failed, 결과 코드를 남긴다. 접수 응답을 못 받고 queued 로 남은 기록도 jobs 가 정리한다
-- DB가 강제하는 것:
--  · 업체 칸(vendor_receipt_no·vendor_result_code)은 popbill_fax 기록에만. 접수 번호는 한 번 정하면 못 바꾼다
--  · popbill_fax 는 접수 번호 없이 sending·delivered 로 갈 수 없다(업체가 받지 않은 전송을 성공으로 만들지 못하게)
--  · bz_app 은 popbill_fax 기록을 delivered 로 만들 수 없다(결과는 jobs 만). 결과 코드도 jobs 만 쓴다
--  · bz_jobs 는 popbill_fax 기록만 읽고 바꾼다

INSERT INTO ref.delivery_status_transition (from_status, to_status) VALUES ('queued','failed');
INSERT INTO ref.claim_target_transition (from_status, to_status) VALUES ('queued','failed');   -- 대상이 전송 기록을 따라간다(shared CLAIM_TARGET_TRANSITIONS 와 같이)

ALTER TABLE app.claim_transmission
  ADD COLUMN vendor_receipt_no  text CHECK (vendor_receipt_no ~ '^[0-9]{1,32}$'),
  ADD COLUMN vendor_result_code integer,
  ADD CONSTRAINT claim_transmission_vendor_only
    CHECK (channel = 'popbill_fax' OR (vendor_receipt_no IS NULL AND vendor_result_code IS NULL));

CREATE FUNCTION app.claim_transmission_vendor_guard() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.vendor_receipt_no IS NOT NULL AND NEW.vendor_receipt_no IS DISTINCT FROM OLD.vendor_receipt_no THEN
    RAISE EXCEPTION 'claim_transmission vendor receipt is immutable' USING ERRCODE = 'BZD06';
  END IF;
  IF NEW.channel = 'popbill_fax' AND NEW.status IN ('sending','delivered') AND NEW.vendor_receipt_no IS NULL THEN
    RAISE EXCEPTION 'popbill_fax transmission needs a vendor receipt before %', NEW.status USING ERRCODE = 'BZD08';
  END IF;
  RETURN NEW;
END $$;
-- 이름순으로 claim_transmission_guard 뒤에 돈다(전이 검사가 먼저)
CREATE TRIGGER claim_transmission_vendor_guard BEFORE INSERT OR UPDATE ON app.claim_transmission
  FOR EACH ROW EXECUTE FUNCTION app.claim_transmission_vendor_guard();
ALTER FUNCTION app.claim_transmission_vendor_guard() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.claim_transmission_vendor_guard() FROM PUBLIC;

-- bz_app: 두 채널 모두 기록, popbill_fax 는 delivered·결과 코드 불가
DROP POLICY via_claim_ins ON app.claim_transmission;
CREATE POLICY via_claim_ins ON app.claim_transmission AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  channel IN ('self_manual','popbill_fax') AND recorded_by_user_id = app.current_user_id()
  AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
               WHERE t.id = claim_transmission.claim_target_id AND app.owner_writable(c.owner_user_id)));
DROP POLICY via_claim_upd ON app.claim_transmission;
CREATE POLICY via_claim_upd ON app.claim_transmission AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (channel IN ('self_manual','popbill_fax') AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
               WHERE t.id = claim_transmission.claim_target_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK ((channel = 'self_manual' OR (status <> 'delivered' AND vendor_result_code IS NULL))
              AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id
               WHERE t.id = claim_transmission.claim_target_id AND app.owner_writable(c.owner_user_id)));
GRANT UPDATE (vendor_receipt_no) ON app.claim_transmission TO bz_app;

-- bz_jobs: popbill_fax 기록만 읽고 결과를 쓴다(테넌트 컨텍스트는 tenant_isolation 이 건다)
CREATE POLICY jobs_vendor_read ON app.claim_transmission AS RESTRICTIVE FOR SELECT TO bz_jobs USING (channel = 'popbill_fax');
CREATE POLICY jobs_vendor_upd ON app.claim_transmission AS RESTRICTIVE FOR UPDATE TO bz_jobs
  USING (channel = 'popbill_fax') WITH CHECK (channel = 'popbill_fax');
GRANT SELECT ON app.claim_transmission TO bz_jobs;
GRANT UPDATE (status, vendor_receipt_no, vendor_result_code) ON app.claim_transmission TO bz_jobs;
