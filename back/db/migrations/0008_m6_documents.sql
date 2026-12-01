-- M6 documents: 청구 문서(보험사별 전송 묶음·청구서·동의서·위임장) (schema.md §3-6, D-024)
-- 문서는 브라우저가 복호화한 값으로 만들고 새 DEK로 암호화해 올린다. 등록은 민감 경로(bz_crypto)만 한다 —
-- claim signed → document_ready 전이가 bz_crypto 전용인 것과 같은 경로(MFA 신선 게이트). 서버는 PDF 평문을 보지 않는다.
-- DB가 강제하는 것:
--  · 문서 등록은 서명이 끝난 청구(signed·document_ready)에만, 파일 = 청구 소유자의 claim_document 용도 파일
--  · (대상, 종류)마다 살아 있는 문서 1개: 새로 등록하면 이전 것은 superseded_by 로 대체 표시
--  · 청구가 draft·canceled로 가면 문서 무효화(invalidated_at), document_ready는 모든 대상에 살아 있는 묶음 문서가 있어야
--  · 문서 행은 불변(대체·무효화 표시만 내부 트리거가)

ALTER TABLE app.claim_target ADD UNIQUE (tenant_id, id);

CREATE TABLE app.claim_document (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_target_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('fax_bundle','claim_form','consent','delegation')),
  file_id uuid NOT NULL,
  form_layout_id uuid REFERENCES ref.claim_form_layout(id),
  page_count smallint NOT NULL CHECK (page_count >= 1),
  pdf_sha256 bytea NOT NULL CHECK (octet_length(pdf_sha256) = 32),   -- 평문 PDF 해시(전송본 동일성 증빙)
  commitment_verified boolean,                   -- untact: 생성 시 commitment 일치 여부
  generated_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  generated_at timestamptz NOT NULL DEFAULT now(),
  superseded_by uuid,
  invalidated_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, claim_target_id) REFERENCES app.claim_target(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, file_id) REFERENCES app.file_object(tenant_id, id),
  -- 새 문서 등록(BEFORE INSERT)이 이전 문서를 새 id로 가리키므로 커밋 시점에 확인한다
  FOREIGN KEY (tenant_id, superseded_by) REFERENCES app.claim_document(tenant_id, id) DEFERRABLE INITIALLY DEFERRED,
  CHECK (superseded_by IS NULL OR superseded_by <> id)
);
CREATE INDEX claim_doc_target ON app.claim_document(claim_target_id) WHERE superseded_by IS NULL;
CREATE UNIQUE INDEX claim_doc_live ON app.claim_document(claim_target_id, kind) WHERE superseded_by IS NULL AND invalidated_at IS NULL;

-- ───────── 규칙 트리거 ─────────
CREATE FUNCTION app.claim_document_before_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE c record; tgt record;
BEGIN
  SELECT t.claim_id, t.form_layout_id INTO tgt FROM app.claim_target t WHERE t.id = NEW.claim_target_id;
  SELECT cl.id, cl.status, cl.owner_user_id, cl.sign_mode INTO c FROM app.claim cl WHERE cl.id = tgt.claim_id;
  IF c.status NOT IN ('signed','document_ready') THEN
    RAISE EXCEPTION 'claim % is % (documents are registered after signing)', c.id, c.status;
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
CREATE TRIGGER claim_document_before_insert BEFORE INSERT ON app.claim_document
  FOR EACH ROW EXECUTE FUNCTION app.claim_document_before_insert();

CREATE FUNCTION app.claim_document_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND current_user = 'bz_owner'
     AND (to_jsonb(NEW) - 'superseded_by' - 'invalidated_at') = (to_jsonb(OLD) - 'superseded_by' - 'invalidated_at')
     AND (OLD.superseded_by IS NULL OR NEW.superseded_by = OLD.superseded_by)
     AND (OLD.invalidated_at IS NULL OR NEW.invalidated_at = OLD.invalidated_at) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'claim_document is immutable';
END $$;
CREATE TRIGGER claim_document_immutable BEFORE UPDATE OR DELETE ON app.claim_document
  FOR EACH ROW EXECUTE FUNCTION app.claim_document_immutable();

-- 0007의 상태 후처리에 문서 규칙을 더한다: draft·canceled → 문서 무효화, document_ready → 모든 대상에 살아 있는 묶음 문서
CREATE OR REPLACE FUNCTION app.claim_after_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE missing int;
BEGIN
  INSERT INTO app.claim_status_history (tenant_id, claim_id, from_status, to_status, actor_user_id, db_role)
  VALUES (NEW.tenant_id, NEW.id, OLD.status, NEW.status, app.current_user_id(),
          COALESCE(NULLIF(current_setting('app.claim_transition_role', true), ''), 'unknown'));
  IF NEW.status IN ('draft','canceled') THEN
    UPDATE app.signature SET invalidated_at = now() WHERE claim_id = NEW.id AND invalidated_at IS NULL;
    UPDATE app.signature_request SET status = 'revoked' WHERE claim_id = NEW.id AND status IN ('pending','opened');
    UPDATE app.claim_document d SET invalidated_at = now() FROM app.claim_target t
     WHERE t.id = d.claim_target_id AND t.claim_id = NEW.id AND d.invalidated_at IS NULL AND d.superseded_by IS NULL;
  END IF;
  IF NEW.status = 'document_ready' THEN
    SELECT count(*) INTO missing FROM app.claim_target t
     WHERE t.claim_id = NEW.id AND NOT EXISTS (SELECT 1 FROM app.claim_document d WHERE d.claim_target_id = t.id
           AND d.kind = 'fax_bundle' AND d.superseded_by IS NULL AND d.invalidated_at IS NULL);
    IF missing > 0 OR NOT EXISTS (SELECT 1 FROM app.claim_target t WHERE t.claim_id = NEW.id) THEN
      RAISE EXCEPTION 'claim % cannot be document_ready: % target(s) without a live fax_bundle document', NEW.id, missing;
    END IF;
  END IF;
  RETURN NULL;
END $$;

-- ───────── RLS ─────────
ALTER TABLE app.claim_document ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim_document FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.claim_document
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.claim_document AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id WHERE t.id = claim_document.claim_target_id));
-- 등록은 민감 경로만, 청구 소유 planner 본인이, 생성자 = 본인
CREATE POLICY owner_only_crypto ON app.claim_document AS RESTRICTIVE TO bz_crypto
  USING (EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c ON c.id = t.claim_id WHERE t.id = claim_document.claim_target_id))
  WITH CHECK (generated_by_user_id = app.current_user_id() AND EXISTS (SELECT 1 FROM app.claim_target t JOIN app.claim c
    ON c.id = t.claim_id WHERE t.id = claim_document.claim_target_id AND c.owner_user_id = app.current_user_id()));
CREATE POLICY internal_mark ON app.claim_document TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY internal_read ON app.claim_target FOR SELECT TO bz_owner USING (true);

-- 민감 경로가 문서 파일 메타를 등록한다(파일 소유자 = 본인)
CREATE POLICY owner_only_crypto_ins ON app.file_object AS RESTRICTIVE FOR INSERT TO bz_crypto
  WITH CHECK (owner_user_id = app.current_user_id() AND purpose = 'claim_document');

-- ───────── GRANT ─────────
GRANT SELECT ON app.claim_document TO bz_app, bz_crypto, bz_jobs;
GRANT INSERT (id, tenant_id, claim_target_id, kind, file_id, form_layout_id, page_count, pdf_sha256, commitment_verified,
              generated_by_user_id) ON app.claim_document TO bz_crypto;
GRANT INSERT (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, enc_format,
              sha256_cipher, page_count) ON app.file_object TO bz_crypto;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0002~0007과 같은 블록) ─────────
DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT format('%I.%I', n.nspname, c.relname) obj, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname IN ('app','ref','audit') AND c.relkind IN ('r','p','v','m','S')
             AND pg_get_userbyid(c.relowner) <> 'bz_owner'
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid
                             AND d.deptype IN ('a','i')) LOOP
    EXECUTE format('ALTER %s %s OWNER TO bz_owner',
                   CASE o.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' ELSE 'TABLE' END, o.obj);
  END LOOP;
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
  FOR o IN SELECT format('%I.%I', n.nspname, t.typname) obj, t.typtype FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
           WHERE n.nspname IN ('app','ref','audit') AND t.typtype IN ('e','d') AND pg_get_userbyid(t.typowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER %s %s OWNER TO bz_owner', CASE o.typtype WHEN 'd' THEN 'DOMAIN' ELSE 'TYPE' END, o.obj);
  END LOOP;
END $$;
