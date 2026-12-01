-- M9 약관·처리방침·위탁 동의 버전 관리(FN-070 / TASK-083, S07).
-- ① ref.consent_document 에 본문 평문(body_text)을 둔다. 설계사용 약관류(planner_terms·privacy_policy·processing_entrustment)는
--    공개 문서라 객체 저장소 대신 DB에 두고 API가 그대로 내보낸다. 시드는 data/legal/<type>/<version>.json → seed:import.
--    본문이 있으면 body_sha256 = sha256(본문)이어야 한다(무엇에 동의했는지 해시로 고정).
-- ② 한 번 만든 문서 버전은 내용을 바꿀 수 없다(동의 근거 보존). 바꿀 수 있는 것은 은퇴 시각(retired_at)뿐이고, 개정은 새 버전 행이다.
-- ③ app.user_legal_acceptance: 설계사(계정) 단위 동의 기록. 테넌트가 아니라 사람(app_user)에 묶인다(여러 조직 소속 가능).
--    본인 행만 읽고 쓴다(RLS), 수락 시각은 DB now()(클라이언트가 정하지 않음), 기록 후 수정·삭제 없음(append-only, 권한 미부여).
--    지금 효력 있는(효력 발생·미은퇴·대체되지 않은 최신) 설계사용 문서에만 동의할 수 있다(트리거).
ALTER TABLE ref.consent_document ADD COLUMN body_text text;
ALTER TABLE ref.consent_document ADD CONSTRAINT consent_document_body_hash
  CHECK (body_text IS NULL OR body_sha256 = sha256(convert_to(body_text, 'UTF8')));

CREATE FUNCTION ref.consent_document_immutable() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF (NEW.id, NEW.consent_type, NEW.version, NEW.body_sha256, NEW.body_object_key, NEW.body_text, NEW.requires_reconsent, NEW.effective_at)
     IS DISTINCT FROM
     (OLD.id, OLD.consent_type, OLD.version, OLD.body_sha256, OLD.body_object_key, OLD.body_text, OLD.requires_reconsent, OLD.effective_at) THEN
    RAISE EXCEPTION 'consent_document: published version is immutable (add a new version)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER consent_document_immutable BEFORE UPDATE ON ref.consent_document
  FOR EACH ROW EXECUTE FUNCTION ref.consent_document_immutable();

CREATE TABLE app.user_legal_acceptance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  consent_document_id uuid NOT NULL REFERENCES ref.consent_document(id),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, consent_document_id)
);
ALTER TABLE app.user_legal_acceptance ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.user_legal_acceptance FORCE ROW LEVEL SECURITY;
CREATE POLICY self_read ON app.user_legal_acceptance FOR SELECT TO bz_app USING (user_id = app.current_user_id());
CREATE POLICY self_insert ON app.user_legal_acceptance FOR INSERT TO bz_app WITH CHECK (user_id = app.current_user_id());
GRANT SELECT ON app.user_legal_acceptance TO bz_app;
GRANT INSERT (user_id, consent_document_id) ON app.user_legal_acceptance TO bz_app;

CREATE FUNCTION app.user_legal_acceptance_check() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (
       SELECT 1 FROM ref.consent_document d
        WHERE d.id = NEW.consent_document_id
          AND d.consent_type IN ('planner_terms', 'privacy_policy', 'processing_entrustment')
          AND d.body_text IS NOT NULL
          AND d.effective_at <= now() AND (d.retired_at IS NULL OR d.retired_at > now())
          -- 대체된 버전(같은 유형에 더 늦게 시행된 미은퇴 문서가 있음)에는 동의할 수 없다
          AND NOT EXISTS (
            SELECT 1 FROM ref.consent_document n
             WHERE n.consent_type = d.consent_type AND n.body_text IS NOT NULL AND n.effective_at > d.effective_at
               AND n.effective_at <= now() AND (n.retired_at IS NULL OR n.retired_at > now()))) THEN
    RAISE EXCEPTION 'user_legal_acceptance: not a current planner legal document';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER user_legal_acceptance_check BEFORE INSERT ON app.user_legal_acceptance
  FOR EACH ROW EXECUTE FUNCTION app.user_legal_acceptance_check();

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ref FROM PUBLIC;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref') AND c.relkind = 'r' AND pg_get_userbyid(c.relowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER TABLE %s OWNER TO bz_owner', o.t);
  END LOOP;
END $$;
