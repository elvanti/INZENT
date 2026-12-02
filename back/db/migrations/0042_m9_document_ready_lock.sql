-- 문서 등록은 signed 에서만.
-- 0008 부터 document_ready 에서도 받아, 준비 완료 뒤 새 문서(본문 아직 없음)가 끼면 청구가 document_ready 인 채
-- 본문 없는 문서를 가진 상태가 됐다. 앱은 signed 에서만 문서를 만든다(문서를 다시 만들려면 draft 로 돌린다).
-- 트리거에서 막아 순차·동시 모두 같은 규칙으로 거부한다(청구 FOR SHARE 잠금은 그대로).
CREATE OR REPLACE FUNCTION app.claim_document_before_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE c record; tgt record;
BEGIN
  SELECT t.claim_id, t.form_layout_id INTO tgt FROM app.claim_target t WHERE t.id = NEW.claim_target_id;
  SELECT cl.id, cl.status, cl.owner_user_id, cl.sign_mode INTO c FROM app.claim cl WHERE cl.id = tgt.claim_id FOR SHARE;
  IF c.status <> 'signed' THEN
    RAISE EXCEPTION 'claim % is % (documents are registered while signed)', c.id, c.status;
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
