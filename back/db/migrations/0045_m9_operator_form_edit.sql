-- 내부 작업자 도구(admin-api, bz_operator)의 양식 편집 권한(2026-12-03, docs/form-editor-plan.md 5단계).
--  · 정본이 git JSON 에서 DB 로 넘어온다: 원본 양식 등록부·태그·청구 템플릿·양식 배치를 운영자가 고친다.
--  · 게시본·폐기본 보호(freeze_published, 0007·0038)는 그대로다. 운영자는 초안만 넣고 고치고 지운다.
--  · 최종 규칙(트리거): 운영자가 넣는 행은 초안뿐, 배치 게시는 게시된 템플릿 밑에서만, 템플릿 게시 시각은 DB 가 찍는다.
--    같은 라인·보험사의 이전 게시본 폐기와 템플릿 게시 때 배치 초안 일괄 게시는 admin-api 가 한 트랜잭션으로 한다.
GRANT INSERT (sha256, title, insurer_id, byte_size), UPDATE (title, insurer_id) ON ref.form_document TO bz_operator;
GRANT INSERT, DELETE ON ref.form_document_tag TO bz_operator;
GRANT INSERT (grp, key, label) ON ref.form_tag TO bz_operator;
GRANT INSERT (line, version, status, schema), UPDATE (schema, status), DELETE ON ref.claim_template TO bz_operator;
GRANT INSERT (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status),
      UPDATE (field_map, status, base_pdf_key, base_pdf_sha256), DELETE
  ON ref.claim_form_layout TO bz_operator;

CREATE FUNCTION ref.operator_form_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF current_user <> 'bz_operator' THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' AND NEW.status <> 'draft' THEN
    RAISE EXCEPTION '%: operator inserts drafts only', TG_TABLE_NAME;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'draft' AND NEW.status = 'published' THEN
    IF TG_TABLE_NAME = 'claim_template' THEN
      NEW.published_at := now();
    ELSIF NOT EXISTS (SELECT 1 FROM ref.claim_template t WHERE t.id = NEW.template_id AND t.status = 'published') THEN
      RAISE EXCEPTION 'claim_form_layout %: publish the template first', NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END $$;
ALTER FUNCTION ref.operator_form_guard() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION ref.operator_form_guard() FROM PUBLIC;
-- freeze_published(BEFORE UPDATE OR DELETE) 와 함께 돈다. 이름 순서상 claim_*_freeze 다음이라 고정 검사를 먼저 통과해야 한다
CREATE TRIGGER claim_template_operator_guard BEFORE INSERT OR UPDATE ON ref.claim_template
  FOR EACH ROW EXECUTE FUNCTION ref.operator_form_guard();
CREATE TRIGGER claim_form_layout_operator_guard BEFORE INSERT OR UPDATE ON ref.claim_form_layout
  FOR EACH ROW EXECUTE FUNCTION ref.operator_form_guard();
