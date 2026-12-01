-- M3 customers: 코드 표·파일·고객(+N1 가드)·관계·계좌·동의 문서/기록·엑셀 가져오기 작업 (schema.md §3-3, §4, TASK-040)
-- RLS는 이 마이그레이션 안에서 증분 적용한다(schema §7 규칙 1~4).
-- 가시성: 고객 소유 설계사 본인 / 테넌트 owner·admin(비민감 열람만, 복호화 불가) / 그 설계사에 배정된 assistant.
-- 쓰기:   소유 설계사 본인 / 배정된 assistant(대리 입력). admin은 남의 고객을 고치지 않는다(D-030 비민감 관리 범위).
-- 암호문(*_enc)은 bz_app이 쓰기만 하고 읽지 못한다(§4-1). 봉투의 DEK는 '그 행 소유 설계사의 active DEK'여야 한다(DB 강제).

-- ───────── 코드 표 (테넌트 무관, 시드는 M10) ─────────
CREATE TABLE ref.code_group (code text PRIMARY KEY, name text NOT NULL, description text);
CREATE TABLE ref.code (
  group_code  text NOT NULL REFERENCES ref.code_group(code),
  code        text NOT NULL,
  label       text NOT NULL,
  parent_code text,
  sort_order  smallint NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  PRIMARY KEY (group_code, code)
);
CREATE TABLE ref.code_map (
  from_group text, from_code text, to_group text, to_code text,
  PRIMARY KEY (from_group, from_code, to_group),
  FOREIGN KEY (from_group, from_code) REFERENCES ref.code(group_code, code),
  FOREIGN KEY (to_group, to_code) REFERENCES ref.code(group_code, code)
);

-- 동의서·위임장 템플릿 버전(S07). 개정 시 새 버전 행, 재동의 필요 여부는 requires_reconsent(extensibility §2)
CREATE TABLE ref.consent_document (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_type text NOT NULL CHECK (consent_type IN
    ('collect_use','unique_id','sensitive','third_party','claim_delegation','planner_terms','privacy_policy','processing_entrustment')),
  version text NOT NULL, body_sha256 bytea NOT NULL, body_object_key text NOT NULL,
  requires_reconsent boolean NOT NULL DEFAULT false,
  effective_at timestamptz NOT NULL, retired_at timestamptz,
  UNIQUE (consent_type, version)
);

-- N1(주민번호 상시 저장)·계좌 저장은 결정 전까지 기본 꺼짐. 켜는 것은 운영자·시드만(D-027).
INSERT INTO ref.feature_flag (key, default_enabled, description) VALUES
  ('customer_rrn_storage', false, '고객 주민번호 13자리 암호문 저장(N1)'),
  ('customer_account_storage', false, '고객 계좌 암호문 저장')
ON CONFLICT (key) DO NOTHING;

-- ───────── 파일 (내용은 브라우저에서 암호화한 뒤 업로드) ─────────
CREATE TABLE app.file_object (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id uuid NOT NULL REFERENCES app.app_user(id),
  purpose       app.file_purpose NOT NULL,
  storage_key   text NOT NULL UNIQUE,
  mime          text NOT NULL,
  size_bytes    bigint NOT NULL CHECK (size_bytes >= 0),
  cipher_bytes  bigint NOT NULL CHECK (cipher_bytes >= 0),
  data_key_id   uuid NOT NULL REFERENCES app.data_key(id),
  enc_format    smallint NOT NULL DEFAULT 1,
  sha256_cipher bytea NOT NULL CHECK (octet_length(sha256_cipher) = 32),
  page_count    smallint CHECK (page_count IS NULL OR page_count >= 0),
  retention_until date,
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz, purged_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app.membership(tenant_id, user_id)
);
CREATE INDEX file_tenant_purpose ON app.file_object(tenant_id, purpose) WHERE deleted_at IS NULL;
CREATE INDEX file_retention ON app.file_object(retention_until) WHERE purged_at IS NULL;

-- ───────── 고객 ─────────
CREATE TABLE app.customer (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id  uuid NOT NULL REFERENCES app.app_user(id),
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  customer_type  text NOT NULL DEFAULT 'managed',
  name           text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  phone          text CHECK (phone IS NULL OR phone ~ '^[0-9]{8,12}$'),
  birth_date     date,
  gender         char(1) CHECK (gender IN ('M','F')),
  rrn_front6     char(6),
  rrn_back1      char(1),
  rrn_enc        app.enc_blob,
  job_code       text,
  job_text       text,
  workplace_name text,
  home_address   text, home_address_detail text,
  office_address text, office_address_detail text,
  is_driver      boolean,
  medical_note_enc app.enc_blob,
  memo           text CHECK (char_length(memo) <= 4000),
  created_via    text NOT NULL CHECK (created_via IN ('manual','excel','untact_link','ocr')),
  version        int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app.membership(tenant_id, user_id),
  CHECK (rrn_front6 IS NULL OR rrn_front6 ~ '^[0-9]{6}$'),
  CHECK (rrn_back1  IS NULL OR rrn_back1  ~ '^[0-9]$')
);
CREATE INDEX customer_owner_name ON app.customer(tenant_id, owner_user_id, name) WHERE deleted_at IS NULL;
CREATE INDEX customer_name_trgm  ON app.customer USING gin (name gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX customer_phone      ON app.customer(tenant_id, phone) WHERE deleted_at IS NULL;
CREATE INDEX customer_dedup      ON app.customer(tenant_id, owner_user_id, name, birth_date, phone) WHERE deleted_at IS NULL;
-- 주민번호 블라인드 인덱스는 만들지 않는다 (scope-draft §5-6)

CREATE TABLE app.customer_relation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  related_customer_id uuid NOT NULL,
  relation_code text NOT NULL,                 -- "customer 기준 related는 ~이다"
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, related_customer_id), CHECK (customer_id <> related_customer_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, related_customer_id) REFERENCES app.customer(tenant_id, id)
);

CREATE TABLE app.customer_bank_account (       -- 플래그 customer_account_storage
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  bank_code text NOT NULL, account_enc app.enc_blob NOT NULL,  -- {number, holder_name, holder_rrn}
  label text, created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id)
);
CREATE INDEX bank_account_customer ON app.customer_bank_account(tenant_id, customer_id) WHERE deleted_at IS NULL;

CREATE TABLE app.consent_record (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  consent_document_id uuid NOT NULL REFERENCES ref.consent_document(id),
  granted boolean NOT NULL,
  method text NOT NULL CHECK (method IN ('in_person_signature','untact_link','paper_upload')),
  signature_id uuid,                            -- FK는 M5에서 추가
  evidence_file_id uuid,
  collected_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  granted_at timestamptz NOT NULL, expires_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, evidence_file_id) REFERENCES app.file_object(tenant_id, id),
  CHECK (expires_at IS NULL OR expires_at > granted_at),
  CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);
CREATE INDEX consent_customer ON app.consent_record(tenant_id, customer_id, consent_document_id);

CREATE TABLE app.excel_import_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  file_id uuid NOT NULL,                       -- 원본도 업로드 즉시 암호화
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','validating','ready','importing','done','failed')),
  row_total int, row_ok int, row_error int,
  report jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(report) = 'array'),  -- [{row, code}]만, 개인정보 금지
  created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  FOREIGN KEY (tenant_id, user_id) REFERENCES app.membership(tenant_id, user_id),
  FOREIGN KEY (tenant_id, file_id) REFERENCES app.file_object(tenant_id, id)
);

-- ───────── 가시성·쓰기 판정 (호출자 권한으로 실행, bz_app 정책 전용) ─────────
CREATE FUNCTION app.owner_visible(p_owner uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p_owner = app.current_user_id()
      OR app.current_role() IN ('owner','admin')
      OR (app.current_role() = 'assistant' AND EXISTS (
            SELECT 1 FROM app.assistant_assignment a WHERE a.tenant_id = app.current_tenant()
              AND a.assistant_user_id = app.current_user_id() AND a.planner_user_id = p_owner AND a.revoked_at IS NULL)) $$;
CREATE FUNCTION app.owner_writable(p_owner uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p_owner = app.current_user_id()
      OR (app.current_role() = 'assistant' AND EXISTS (
            SELECT 1 FROM app.assistant_assignment a WHERE a.tenant_id = app.current_tenant()
              AND a.assistant_user_id = app.current_user_id() AND a.planner_user_id = p_owner AND a.revoked_at IS NULL)) $$;

-- ───────── 규칙 트리거 ─────────
-- N1 가드(schema §3-3): 플래그가 꺼진 테넌트는 주민번호 13자리 암호문을 저장할 수 없다.
CREATE FUNCTION app.guard_customer_rrn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rrn_enc IS NOT NULL AND NOT app.feature_enabled(NEW.tenant_id, 'customer_rrn_storage') THEN
    RAISE EXCEPTION 'customer_rrn_storage disabled for tenant (N1)' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_rrn_guard BEFORE INSERT OR UPDATE OF rrn_enc ON app.customer
  FOR EACH ROW EXECUTE FUNCTION app.guard_customer_rrn();

CREATE FUNCTION app.guard_customer_account() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT app.feature_enabled(NEW.tenant_id, 'customer_account_storage') THEN
    RAISE EXCEPTION 'customer_account_storage disabled for tenant' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_account_guard BEFORE INSERT OR UPDATE OF account_enc ON app.customer_bank_account
  FOR EACH ROW EXECUTE FUNCTION app.guard_customer_account();

-- 암호문·파일의 DEK = 그 행 소유 설계사(같은 테넌트)의 active DEK. 남의 DEK로 암호화하면 소유자가 못 열고
-- 남(그 DEK의 소유자)이 열 수 있게 되므로 막는다. DEFINER: 호출자는 data_key를 다 볼 수 없다(assistant 대리 입력 등).
CREATE FUNCTION app.assert_dek_owner(p_dek uuid, p_tenant uuid, p_owner uuid, p_what text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = p_dek AND k.tenant_id = p_tenant
                 AND k.owner_user_id = p_owner AND k.status = 'active') THEN
    RAISE EXCEPTION '%: data key % is not an active key of the owner in this tenant', p_what, p_dek;
  END IF;
END $$;

CREATE FUNCTION app.customer_enc_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.rrn_enc IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.rrn_enc IS DISTINCT FROM OLD.rrn_enc) THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.rrn_enc), NEW.tenant_id, NEW.owner_user_id, 'customer.rrn_enc');
  END IF;
  IF NEW.medical_note_enc IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.medical_note_enc IS DISTINCT FROM OLD.medical_note_enc) THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.medical_note_enc), NEW.tenant_id, NEW.owner_user_id, 'customer.medical_note_enc');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_enc_owner BEFORE INSERT OR UPDATE OF rrn_enc, medical_note_enc ON app.customer
  FOR EACH ROW EXECUTE FUNCTION app.customer_enc_owner();

CREATE FUNCTION app.bank_account_enc_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_owner uuid;
BEGIN
  SELECT c.owner_user_id INTO v_owner FROM app.customer c WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'customer_bank_account: customer % not found in tenant', NEW.customer_id;
  END IF;
  PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.account_enc), NEW.tenant_id, v_owner, 'customer_bank_account.account_enc');
  RETURN NEW;
END $$;
CREATE TRIGGER bank_account_enc_owner BEFORE INSERT OR UPDATE OF account_enc ON app.customer_bank_account
  FOR EACH ROW EXECUTE FUNCTION app.bank_account_enc_owner();

CREATE FUNCTION app.file_dek_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM app.assert_dek_owner(NEW.data_key_id, NEW.tenant_id, NEW.owner_user_id, 'file_object.data_key_id');
  RETURN NEW;
END $$;
CREATE TRIGGER file_dek_owner BEFORE INSERT ON app.file_object
  FOR EACH ROW EXECUTE FUNCTION app.file_dek_owner();

-- 고객 수정마다 version +1, updated_at 갱신(낙관적 잠금은 API가 WHERE version = $v 로)
CREATE FUNCTION app.customer_bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER customer_bump_version BEFORE UPDATE ON app.customer
  FOR EACH ROW EXECUTE FUNCTION app.customer_bump_version();

-- ───────── RLS ─────────
ALTER TABLE app.file_object           ENABLE ROW LEVEL SECURITY; ALTER TABLE app.file_object           FORCE ROW LEVEL SECURITY;
ALTER TABLE app.customer              ENABLE ROW LEVEL SECURITY; ALTER TABLE app.customer              FORCE ROW LEVEL SECURITY;
ALTER TABLE app.customer_relation     ENABLE ROW LEVEL SECURITY; ALTER TABLE app.customer_relation     FORCE ROW LEVEL SECURITY;
ALTER TABLE app.customer_bank_account ENABLE ROW LEVEL SECURITY; ALTER TABLE app.customer_bank_account FORCE ROW LEVEL SECURITY;
ALTER TABLE app.consent_record        ENABLE ROW LEVEL SECURITY; ALTER TABLE app.consent_record        FORCE ROW LEVEL SECURITY;
ALTER TABLE app.excel_import_job      ENABLE ROW LEVEL SECURITY; ALTER TABLE app.excel_import_job      FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.file_object
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.customer
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.customer_relation
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.customer_bank_account
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.consent_record
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.excel_import_job
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

-- customer (schema §4 owner_scope). 명령별 RESTRICTIVE로 나눠 SELECT 정책을 깨지 않는다(#26 패턴).
CREATE POLICY owner_scope_read ON app.customer AS RESTRICTIVE FOR SELECT TO bz_app USING (app.owner_visible(owner_user_id));
CREATE POLICY owner_scope_ins  ON app.customer AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.owner_writable(owner_user_id) AND created_by_user_id = app.current_user_id());
CREATE POLICY owner_scope_upd  ON app.customer AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.owner_writable(owner_user_id)) WITH CHECK (app.owner_writable(owner_user_id));
-- 민감 경로(bz_crypto)는 소유 설계사 본인 것만(복호화 주체 = 소유자 기기, admin·assistant는 못 연다)
CREATE POLICY owner_only_crypto ON app.customer AS RESTRICTIVE FOR SELECT TO bz_crypto USING (owner_user_id = app.current_user_id());
CREATE POLICY internal_read ON app.customer FOR SELECT TO bz_owner USING (true);   -- bank_account_enc_owner

-- 자식 행은 부모 고객의 가시성·쓰기 권한을 따른다(정책 안 서브쿼리에도 customer RLS가 걸린다)
CREATE POLICY via_customer_read ON app.customer_relation AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_relation.customer_id)
  AND EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_relation.related_customer_id));
CREATE POLICY via_customer_ins ON app.customer_relation AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_relation.customer_id AND app.owner_writable(c.owner_user_id))
  AND EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_relation.related_customer_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_customer_del ON app.customer_relation AS RESTRICTIVE FOR DELETE TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_relation.customer_id AND app.owner_writable(c.owner_user_id)));

CREATE POLICY via_customer_read ON app.customer_bank_account AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_bank_account.customer_id));
CREATE POLICY via_customer_ins ON app.customer_bank_account AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_bank_account.customer_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_customer_upd ON app.customer_bank_account AS RESTRICTIVE FOR UPDATE TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_bank_account.customer_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY owner_only_crypto ON app.customer_bank_account AS RESTRICTIVE FOR SELECT TO bz_crypto USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = customer_bank_account.customer_id AND c.owner_user_id = app.current_user_id()));

CREATE POLICY via_customer_read ON app.consent_record AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = consent_record.customer_id));
CREATE POLICY via_customer_ins ON app.consent_record AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  collected_by_user_id = app.current_user_id()
  AND EXISTS (SELECT 1 FROM app.customer c WHERE c.id = consent_record.customer_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY via_customer_upd ON app.consent_record AS RESTRICTIVE FOR UPDATE TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = consent_record.customer_id AND app.owner_writable(c.owner_user_id)));

CREATE POLICY owner_scope_read ON app.file_object AS RESTRICTIVE FOR SELECT TO bz_app USING (app.owner_visible(owner_user_id));
CREATE POLICY owner_scope_ins  ON app.file_object AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (app.owner_writable(owner_user_id));
CREATE POLICY owner_scope_upd  ON app.file_object AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.owner_writable(owner_user_id)) WITH CHECK (app.owner_writable(owner_user_id));
CREATE POLICY owner_only_crypto ON app.file_object AS RESTRICTIVE FOR SELECT TO bz_crypto USING (owner_user_id = app.current_user_id());

CREATE POLICY self_or_admin_read ON app.excel_import_job AS RESTRICTIVE FOR SELECT TO bz_app
  USING (user_id = app.current_user_id() OR app.current_role() IN ('owner','admin'));
CREATE POLICY self_ins ON app.excel_import_job AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (user_id = app.current_user_id());
CREATE POLICY self_upd ON app.excel_import_job AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (user_id = app.current_user_id()) WITH CHECK (user_id = app.current_user_id());

-- ───────── 열 단위 GRANT (§4-1: bz_app은 *_enc SELECT 불가, 소유·출처·생성 정보는 수정 불가) ─────────
GRANT SELECT ON ref.code_group, ref.code, ref.code_map, ref.consent_document TO bz_app, bz_crypto, bz_jobs, bz_operator;

GRANT SELECT (id, tenant_id, owner_user_id, created_by_user_id, customer_type, name, phone, birth_date, gender,
              rrn_front6, rrn_back1, job_code, job_text, workplace_name, home_address, home_address_detail,
              office_address, office_address_detail, is_driver, memo, created_via, version, created_at, updated_at, deleted_at)
  ON app.customer TO bz_app;
GRANT INSERT (id, tenant_id, owner_user_id, created_by_user_id, customer_type, name, phone, birth_date, gender,
              rrn_front6, rrn_back1, rrn_enc, job_code, job_text, workplace_name, home_address, home_address_detail,
              office_address, office_address_detail, is_driver, medical_note_enc, memo, created_via)
  ON app.customer TO bz_app;
GRANT UPDATE (customer_type, name, phone, birth_date, gender, rrn_front6, rrn_back1, rrn_enc, job_code, job_text,
              workplace_name, home_address, home_address_detail, office_address, office_address_detail, is_driver,
              medical_note_enc, memo, deleted_at)
  ON app.customer TO bz_app;
GRANT SELECT ON app.customer TO bz_crypto;

GRANT SELECT, DELETE ON app.customer_relation TO bz_app;
GRANT INSERT (id, tenant_id, customer_id, related_customer_id, relation_code) ON app.customer_relation TO bz_app;

GRANT SELECT (id, tenant_id, customer_id, bank_code, label, created_at, deleted_at) ON app.customer_bank_account TO bz_app;
GRANT INSERT (id, tenant_id, customer_id, bank_code, account_enc, label) ON app.customer_bank_account TO bz_app;
GRANT UPDATE (bank_code, account_enc, label, deleted_at) ON app.customer_bank_account TO bz_app;
GRANT SELECT ON app.customer_bank_account TO bz_crypto;

GRANT SELECT ON app.consent_record TO bz_app;
GRANT INSERT (id, tenant_id, customer_id, consent_document_id, granted, method, evidence_file_id, collected_by_user_id,
              granted_at, expires_at) ON app.consent_record TO bz_app;
GRANT UPDATE (revoked_at) ON app.consent_record TO bz_app;

GRANT SELECT ON app.file_object TO bz_app, bz_crypto;
GRANT INSERT (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, enc_format,
              sha256_cipher, page_count) ON app.file_object TO bz_app;
GRANT UPDATE (deleted_at) ON app.file_object TO bz_app;

GRANT SELECT ON app.excel_import_job TO bz_app;
GRANT INSERT (id, tenant_id, user_id, file_id) ON app.excel_import_job TO bz_app;
GRANT UPDATE (status, row_total, row_ok, row_error, report, finished_at) ON app.excel_import_job TO bz_app;

-- ───────── 함수 EXECUTE ─────────
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.owner_visible(uuid), app.owner_writable(uuid) TO bz_app;

-- ───────── 소유자 = bz_owner (0002~0004와 같은 블록) ─────────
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
