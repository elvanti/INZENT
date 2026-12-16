-- 이미 선택한 배치는 교체 게시 뒤에도 같은 보험사·청구에서 문서로 만들 수 있다.
-- 새로 고르거나 청구·보험사를 바꿀 때는 게시본만 허용한다(0020).
CREATE OR REPLACE FUNCTION app.claim_target_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM app.assert_claim_draft(OLD.claim_id, 'claim_target');
    RETURN OLD;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' THEN RAISE EXCEPTION 'claim_target must start as pending'; END IF;
    PERFORM app.assert_claim_draft(NEW.claim_id, 'claim_target');
  ELSE
    IF NEW.claim_id <> OLD.claim_id OR NEW.seq <> OLD.seq OR NEW.insurer_id <> OLD.insurer_id
       OR NEW.form_layout_id IS DISTINCT FROM OLD.form_layout_id OR NEW.fax_number_snapshot IS DISTINCT FROM OLD.fax_number_snapshot
       OR NEW.is_group_insurance <> OLD.is_group_insurance THEN
      PERFORM app.assert_claim_draft(NEW.claim_id, 'claim_target');
    END IF;
    IF NEW.status <> OLD.status AND NOT EXISTS (SELECT 1 FROM ref.claim_target_transition
                                               WHERE from_status = OLD.status AND to_status = NEW.status) THEN
      RAISE EXCEPTION 'illegal claim_target transition % -> %', OLD.status, NEW.status;
    END IF;
  END IF;
  IF NEW.form_layout_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.form_layout_id IS DISTINCT FROM OLD.form_layout_id
       OR NEW.claim_id IS DISTINCT FROM OLD.claim_id OR NEW.insurer_id IS DISTINCT FROM OLD.insurer_id
      OR (OLD.status = 'pending' AND NEW.status = 'document_ready')) AND NOT EXISTS (
       SELECT 1 FROM ref.claim_form_layout l JOIN app.claim c ON c.template_id = l.template_id
        WHERE l.id = NEW.form_layout_id AND c.id = NEW.claim_id AND (
      l.status = 'published' OR (
        l.status = 'retired' AND TG_OP = 'UPDATE' AND NEW.form_layout_id = OLD.form_layout_id
        AND NEW.claim_id = OLD.claim_id AND NEW.insurer_id = OLD.insurer_id
      )
    )
          AND (l.insurer_id IS NULL OR l.insurer_id = NEW.insurer_id)) THEN
    RAISE EXCEPTION 'form layout % does not fit this claim/insurer', NEW.form_layout_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
ALTER FUNCTION app.claim_target_guard() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.claim_target_guard() FROM PUBLIC;

-- 재청구 때 템플릿이 바뀌면 새 양식으로 내용을 검토하고 저장하기 전에는 서명 단계로 갈 수 없다.
ALTER TABLE app.claim ADD COLUMN template_review_required boolean NOT NULL DEFAULT false;
GRANT SELECT (template_review_required), UPDATE (template_review_required) ON app.claim TO bz_app;

CREATE FUNCTION app.claim_template_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.template_review_required := NEW.reclaim_of_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM app.claim c WHERE c.tenant_id = NEW.tenant_id AND c.id = NEW.reclaim_of_id
        AND c.template_id <> NEW.template_id
    );
  ELSIF OLD.template_review_required AND NEW.status NOT IN ('draft','canceled') THEN
    RAISE EXCEPTION '재청구 양식을 확인하고 저장해 주세요.' USING ERRCODE = 'BZR01';
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION app.claim_template_review() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.claim_template_review() FROM PUBLIC;
CREATE TRIGGER claim_template_review BEFORE INSERT OR UPDATE OF status ON app.claim
  FOR EACH ROW EXECUTE FUNCTION app.claim_template_review();
