-- M5 claims: 템플릿·양식 배치·청구·당사자·대상·첨부·서명 링크·서명·상태 이력 (schema.md §3-5, §5, D-006a, D-031, TASK-061)
-- RLS·열 GRANT는 증분 적용(§7). 청구는 고객과 같은 가시성(소유 planner / owner·admin / 배정 assistant)과 쓰기 규칙을 따른다.
-- DB가 강제하는 것:
--  · 상태 전이 표(ref.claim_status_transition, packages/shared claims/status.ts 와 같은 내용), document_ready는 bz_crypto만
--  · 내용 잠금: 청구 내용·당사자·대상·첨부는 draft에서만 바뀐다(서명·문서가 덮는 내용이 몰래 바뀌지 않게)
--  · 서명 무효화: signed/awaiting_signature/document_ready → draft 이면 그 청구의 서명은 invalidated_at 표시(삭제 아님)
--  · 대상 1..3사(D-006a), 첨부 합계 50장, 암호문·파일 DEK = 청구 소유 planner의 active DEK

-- ───────── 템플릿·양식 (게시 후 불변) ─────────
CREATE TABLE ref.claim_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line app.insurance_line NOT NULL,
  version int NOT NULL CHECK (version >= 1),
  status text NOT NULL CHECK (status IN ('draft','published','retired')),
  schema jsonb NOT NULL CHECK (jsonb_typeof(schema) = 'object'),
  published_at timestamptz,
  UNIQUE (line, version),
  CHECK (status = 'draft' OR published_at IS NOT NULL)
);
CREATE TABLE ref.claim_form_layout (            -- 보험사별 PDF 양식 오버레이 (F12)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES ref.claim_template(id),
  insurer_id smallint REFERENCES ref.insurer(id),  -- NULL = 범용(자체 서식)
  version int NOT NULL CHECK (version >= 1),
  base_pdf_key text,
  base_pdf_sha256 bytea,
  field_map jsonb NOT NULL CHECK (jsonb_typeof(field_map) = 'array'),
  status text NOT NULL CHECK (status IN ('draft','published','retired')),
  UNIQUE NULLS NOT DISTINCT (template_id, insurer_id, version),
  CHECK ((base_pdf_key IS NULL) = (base_pdf_sha256 IS NULL))
);

-- 게시된 템플릿·양식은 내용을 바꿀 수 없다(새 버전 발행). 허용: draft→published, published→retired.
CREATE FUNCTION ref.freeze_published() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'draft' THEN RAISE EXCEPTION '%: published/retired rows cannot be deleted', TG_TABLE_NAME; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'draft' THEN
    IF (to_jsonb(NEW) - 'status') IS DISTINCT FROM (to_jsonb(OLD) - 'status')
       OR NOT (OLD.status = 'published' AND NEW.status = 'retired' OR NEW.status = OLD.status) THEN
      RAISE EXCEPTION '%: % row is frozen (publish a new version)', TG_TABLE_NAME, OLD.status;
    END IF;
  ELSIF NEW.status = 'retired' THEN
    RAISE EXCEPTION '%: draft cannot be retired directly', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER claim_template_freeze BEFORE UPDATE OR DELETE ON ref.claim_template
  FOR EACH ROW EXECUTE FUNCTION ref.freeze_published();
CREATE TRIGGER claim_form_layout_freeze BEFORE UPDATE OR DELETE ON ref.claim_form_layout
  FOR EACH ROW EXECUTE FUNCTION ref.freeze_published();

-- ───────── 전이 표 ─────────
CREATE TABLE ref.claim_status_transition (
  from_status app.claim_status NOT NULL, to_status app.claim_status NOT NULL,
  crypto_only boolean NOT NULL DEFAULT false, PRIMARY KEY (from_status, to_status)
);
INSERT INTO ref.claim_status_transition (from_status, to_status, crypto_only) VALUES
  ('draft','signed',false), ('draft','awaiting_signature',false), ('awaiting_signature','signed',false),
  ('awaiting_signature','draft',false), ('signed','draft',false), ('signed','document_ready',true),
  ('document_ready','draft',false), ('document_ready','sending',false), ('sending','sent',false),
  ('sending','partially_failed',false), ('sending','failed',false), ('sending','canceled',false),
  ('partially_failed','sending',false), ('failed','sending',false), ('draft','canceled',false),
  ('awaiting_signature','canceled',false), ('signed','canceled',false);

CREATE TABLE ref.claim_target_transition (
  from_status app.target_status NOT NULL, to_status app.target_status NOT NULL, PRIMARY KEY (from_status, to_status)
);
INSERT INTO ref.claim_target_transition (from_status, to_status) VALUES
  ('pending','document_ready'), ('document_ready','queued'), ('queued','sending'), ('sending','delivered'),
  ('sending','failed'), ('queued','canceled'), ('failed','queued');

-- ───────── 청구 ─────────
CREATE TABLE app.tenant_counter (tenant_id uuid PRIMARY KEY REFERENCES app.tenant(id), claim_seq bigint NOT NULL DEFAULT 0);

CREATE TABLE app.claim (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id    uuid NOT NULL REFERENCES app.app_user(id),
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  claim_no         bigint NOT NULL,
  line             app.insurance_line NOT NULL,
  template_id      uuid NOT NULL REFERENCES ref.claim_template(id),
  status           app.claim_status NOT NULL DEFAULT 'draft',
  sign_mode        text NOT NULL CHECK (sign_mode IN ('in_person','untact')),
  source           text NOT NULL DEFAULT 'planner' CHECK (source IN ('planner','reclaim','untact_link','webzine')),
  reclaim_of_id    uuid,
  insured_customer_id uuid,
  insured_name     text NOT NULL CHECK (char_length(insured_name) BETWEEN 1 AND 100),
  accident_type    text CHECK (accident_type IN ('disease','injury','traffic')),
  accident_date    date,
  values           jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(values) = 'object'),
  values_enc       app.enc_blob,
  payment_type     text CHECK (payment_type IN ('existing','general','auto_transfer')),
  bank_code        text,
  account_enc      app.enc_blob,
  notice_recipient text CHECK (notice_recipient IN ('insured','contractor','beneficiary','agent')),
  commitment_hash  bytea CHECK (commitment_hash IS NULL OR octet_length(commitment_hash) = 32),
  memo             text CHECK (char_length(memo) <= 4000),
  paid_amount_krw  bigint CHECK (paid_amount_krw >= 0),
  paid_at          date,
  submitted_at timestamptz, completed_at timestamptz,
  retention_until  date,                         -- 기본 생성+3년 [법률·보안 검토, N41]
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (tenant_id, claim_no),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app.membership(tenant_id, user_id),
  FOREIGN KEY (tenant_id, insured_customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, reclaim_of_id) REFERENCES app.claim(tenant_id, id),
  CHECK ((source = 'reclaim') = (reclaim_of_id IS NOT NULL))
);
CREATE INDEX claim_list   ON app.claim(tenant_id, owner_user_id, status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX claim_insured ON app.claim(tenant_id, insured_customer_id) WHERE deleted_at IS NULL;
CREATE INDEX claim_retention ON app.claim(retention_until);

CREATE TABLE app.claim_party (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  claim_id      uuid NOT NULL,
  role          app.party_role NOT NULL,
  same_as_role  app.party_role,
  customer_id   uuid,
  name          text,
  rrn_front6    char(6), rrn_back1 char(1),
  rrn_enc       app.enc_blob,
  phone         text CHECK (phone IS NULL OR phone ~ '^[0-9]{8,12}$'),
  job_code      text,
  job_text      text,
  workplace     text,
  address       text,
  relation_code text,
  id_card_type  text CHECK (id_card_type IN ('resident_card','driver_license')),
  id_card_enc   app.enc_blob,
  extra         jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(extra) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, role),
  CHECK (same_as_role IS NULL OR same_as_role <> role),
  CHECK (rrn_front6 IS NULL OR rrn_front6 ~ '^[0-9]{6}$'),
  CHECK (rrn_back1  IS NULL OR rrn_back1  ~ '^[0-9]$'),
  FOREIGN KEY (tenant_id, claim_id) REFERENCES app.claim(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id)
);

CREATE TABLE app.claim_target (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  claim_id      uuid NOT NULL,
  seq           smallint NOT NULL CHECK (seq BETWEEN 1 AND 3),
  insurer_id    smallint NOT NULL REFERENCES ref.insurer(id),
  form_layout_id uuid REFERENCES ref.claim_form_layout(id),
  fax_number_snapshot text CHECK (fax_number_snapshot IS NULL OR fax_number_snapshot ~ '^[0-9]{8,12}$'),
  is_group_insurance boolean NOT NULL DEFAULT false,
  status        app.target_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, insurer_id), UNIQUE (claim_id, seq),
  FOREIGN KEY (tenant_id, claim_id) REFERENCES app.claim(tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE app.claim_attachment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_id uuid NOT NULL,
  file_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'document' CHECK (kind IN ('document','fax_memo','id_card')),
  page_order int NOT NULL CHECK (page_order >= 1),
  image_mode text NOT NULL DEFAULT 'original' CHECK (image_mode IN ('original','scan')),
  page_count smallint NOT NULL DEFAULT 1 CHECK (page_count BETWEEN 1 AND 50),
  uploaded_by text NOT NULL CHECK (uploaded_by IN ('planner','customer')),
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  FOREIGN KEY (tenant_id, claim_id) REFERENCES app.claim(tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, file_id) REFERENCES app.file_object(tenant_id, id)
);
CREATE UNIQUE INDEX attach_order ON app.claim_attachment(claim_id, page_order) WHERE deleted_at IS NULL;

CREATE TABLE app.signature_request (            -- 비대면 서명 링크 (F16, D-031)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_id uuid NOT NULL,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  roles app.party_role[] NOT NULL CHECK (cardinality(roles) >= 1),
  second_factor text NOT NULL DEFAULT 'birth_date',
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  verified_at timestamptz,
  status app.sigreq_status NOT NULL DEFAULT 'pending',
  recipient_phone_last4 char(4) CHECK (recipient_phone_last4 IS NULL OR recipient_phone_last4 ~ '^[0-9]{4}$'),
  sent_count smallint NOT NULL DEFAULT 0, last_sent_at timestamptz,
  expires_at timestamptz NOT NULL,
  opened_at timestamptz, submitted_at timestamptz,
  created_by uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'submitted' OR verified_at IS NOT NULL),   -- D-031
  CHECK (expires_at > created_at),
  FOREIGN KEY (tenant_id, claim_id) REFERENCES app.claim(tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX sigreq_one_open ON app.signature_request(claim_id) WHERE status IN ('pending','opened');

CREATE TABLE app.signature (                    -- 불변. 무효화는 invalidated_at 표시만(서명 증거 보존, 재서명 허용)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_id uuid NOT NULL,
  party_role app.party_role NOT NULL,
  signer_name text NOT NULL,
  method text NOT NULL CHECK (method IN ('in_person','untact')),
  signature_request_id uuid REFERENCES app.signature_request(id),
  image_file_id uuid NOT NULL,
  stroke_enc app.enc_blob,
  preview_sha256 bytea NOT NULL CHECK (octet_length(preview_sha256) = 32),
  commitment_sha256 bytea CHECK (commitment_sha256 IS NULL OR octet_length(commitment_sha256) = 32),
  consent_document_ids uuid[] NOT NULL DEFAULT '{}',
  ip inet, user_agent text, device jsonb NOT NULL DEFAULT '{}',
  signed_at timestamptz NOT NULL,
  invalidated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id),
  CHECK ((method = 'untact') = (signature_request_id IS NOT NULL)),
  FOREIGN KEY (tenant_id, claim_id) REFERENCES app.claim(tenant_id, id),
  FOREIGN KEY (tenant_id, image_file_id) REFERENCES app.file_object(tenant_id, id)
);
CREATE UNIQUE INDEX signature_live ON app.signature(claim_id, party_role) WHERE invalidated_at IS NULL;
ALTER TABLE app.consent_record ADD FOREIGN KEY (tenant_id, signature_id) REFERENCES app.signature(tenant_id, id);

CREATE TABLE app.claim_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL, claim_id uuid NOT NULL,
  from_status app.claim_status, to_status app.claim_status NOT NULL,
  actor_user_id uuid, db_role text NOT NULL, reason text,
  at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, claim_id) REFERENCES app.claim(tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX claim_history_claim ON app.claim_status_history(claim_id, at);

-- ───────── 규칙 트리거 ─────────
-- assert_dek_owner(0005)를 앱 역할에 실행 허용하기 전에 조였다: 테넌트 컨텍스트가 있으면 그 테넌트 DEK만 판정한다
-- (다른 테넌트 DEK id 존재 여부를 떠보는 경로 차단). 컨텍스트 없는 경로(마이그레이션·시드)는 그대로.
CREATE OR REPLACE FUNCTION app.assert_dek_owner(p_dek uuid, p_tenant uuid, p_owner uuid, p_what text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF app.current_tenant() IS NOT NULL AND p_tenant IS DISTINCT FROM app.current_tenant() THEN
    RAISE EXCEPTION '%: tenant % is not the current tenant', p_what, p_tenant;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.data_key k WHERE k.id = p_dek AND k.tenant_id = p_tenant
                 AND k.owner_user_id = p_owner AND k.status = 'active') THEN
    RAISE EXCEPTION '%: data key % is not an active key of the owner in this tenant', p_what, p_dek;
  END IF;
END $$;

-- 청구 생성(DEFINER: 카운터·템플릿은 호출자가 직접 못 만진다): 번호 부여, 템플릿 게시·업권 일치, 보관 기한 기본값, DEK 소유
CREATE FUNCTION app.claim_before_insert() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NEW.status <> 'draft' THEN RAISE EXCEPTION 'claim must start as draft'; END IF;
  IF NOT EXISTS (SELECT 1 FROM ref.claim_template t WHERE t.id = NEW.template_id AND t.status = 'published' AND t.line = NEW.line) THEN
    RAISE EXCEPTION 'claim template % is not a published template of line %', NEW.template_id, NEW.line;
  END IF;
  INSERT INTO app.tenant_counter AS c (tenant_id, claim_seq) VALUES (NEW.tenant_id, 1)
    ON CONFLICT (tenant_id) DO UPDATE SET claim_seq = c.claim_seq + 1
    RETURNING c.claim_seq INTO NEW.claim_no;
  NEW.retention_until := COALESCE(NEW.retention_until, (NEW.created_at + interval '3 years')::date);
  IF NEW.values_enc IS NOT NULL THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.values_enc), NEW.tenant_id, NEW.owner_user_id, 'claim.values_enc');
  END IF;
  IF NEW.account_enc IS NOT NULL THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.account_enc), NEW.tenant_id, NEW.owner_user_id, 'claim.account_enc');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER claim_before_insert BEFORE INSERT ON app.claim
  FOR EACH ROW EXECUTE FUNCTION app.claim_before_insert();

-- 청구 수정(INVOKER: current_user로 crypto 전용 전이를 판정한다)
CREATE FUNCTION app.claim_before_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t ref.claim_status_transition;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT * INTO t FROM ref.claim_status_transition WHERE from_status = OLD.status AND to_status = NEW.status;
    IF NOT FOUND THEN RAISE EXCEPTION 'illegal claim transition % -> %', OLD.status, NEW.status; END IF;
    IF t.crypto_only AND current_user <> 'bz_crypto' THEN
      RAISE EXCEPTION 'claim transition % -> % requires the sensitive path (bz_crypto)', OLD.status, NEW.status;
    END IF;
    IF OLD.deleted_at IS NOT NULL THEN RAISE EXCEPTION 'deleted claim cannot change status'; END IF;
    IF NEW.status = 'sending' AND OLD.submitted_at IS NULL THEN NEW.submitted_at := now(); END IF;
    IF NEW.status = 'sent' THEN NEW.completed_at := now(); END IF;
    -- 이력 행의 실행 역할: AFTER 트리거(DEFINER)에서는 current_user가 bz_owner라 여기서 넘긴다
    PERFORM set_config('app.claim_transition_role', current_user, true);
  END IF;
  IF NEW.deleted_at IS NOT NULL AND OLD.deleted_at IS NULL AND NEW.status = 'sending' THEN
    RAISE EXCEPTION 'claim cannot be deleted while sending';
  END IF;
  -- 내용 잠금: 서명·문서가 덮는 내용은 draft(또는 draft로 되돌리는 같은 UPDATE)에서만 바뀐다
  IF NEW.status <> 'draft' AND (
       NEW.line IS DISTINCT FROM OLD.line OR NEW.template_id IS DISTINCT FROM OLD.template_id
    OR NEW.sign_mode IS DISTINCT FROM OLD.sign_mode OR NEW.insured_customer_id IS DISTINCT FROM OLD.insured_customer_id
    OR NEW.insured_name IS DISTINCT FROM OLD.insured_name OR NEW.accident_type IS DISTINCT FROM OLD.accident_type
    OR NEW.accident_date IS DISTINCT FROM OLD.accident_date OR NEW.values IS DISTINCT FROM OLD.values
    OR NEW.values_enc IS DISTINCT FROM OLD.values_enc OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
    OR NEW.bank_code IS DISTINCT FROM OLD.bank_code OR NEW.account_enc IS DISTINCT FROM OLD.account_enc
    OR NEW.notice_recipient IS DISTINCT FROM OLD.notice_recipient) THEN
    RAISE EXCEPTION 'claim content can change only in draft (status %)', NEW.status;
  END IF;
  IF NEW.commitment_hash IS DISTINCT FROM OLD.commitment_hash AND NEW.status NOT IN ('draft','awaiting_signature') THEN
    RAISE EXCEPTION 'commitment_hash can change only while issuing a signing link';
  END IF;
  IF NEW.template_id IS DISTINCT FROM OLD.template_id OR NEW.line IS DISTINCT FROM OLD.line THEN
    PERFORM app.assert_published_template(NEW.template_id, NEW.line);
  END IF;
  IF NEW.values_enc IS NOT NULL AND NEW.values_enc IS DISTINCT FROM OLD.values_enc THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.values_enc), NEW.tenant_id, NEW.owner_user_id, 'claim.values_enc');
  END IF;
  IF NEW.account_enc IS NOT NULL AND NEW.account_enc IS DISTINCT FROM OLD.account_enc THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.account_enc), NEW.tenant_id, NEW.owner_user_id, 'claim.account_enc');
  END IF;
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER claim_before_update BEFORE UPDATE ON app.claim
  FOR EACH ROW EXECUTE FUNCTION app.claim_before_update();

CREATE FUNCTION app.assert_published_template(p_template uuid, p_line app.insurance_line) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM ref.claim_template t WHERE t.id = p_template AND t.status = 'published' AND t.line = p_line) THEN
    RAISE EXCEPTION 'claim template % is not a published template of line %', p_template, p_line;
  END IF;
END $$;

-- 상태가 바뀐 뒤(DEFINER): 이력 기록, draft·취소로 돌아가면 서명 무효화·열린 서명 링크 회수
CREATE FUNCTION app.claim_after_status() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  INSERT INTO app.claim_status_history (tenant_id, claim_id, from_status, to_status, actor_user_id, db_role)
  VALUES (NEW.tenant_id, NEW.id, OLD.status, NEW.status, app.current_user_id(),
          COALESCE(NULLIF(current_setting('app.claim_transition_role', true), ''), 'unknown'));
  IF NEW.status IN ('draft','canceled') THEN
    UPDATE app.signature SET invalidated_at = now() WHERE claim_id = NEW.id AND invalidated_at IS NULL;
    UPDATE app.signature_request SET status = 'revoked' WHERE claim_id = NEW.id AND status IN ('pending','opened');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER claim_after_status AFTER UPDATE OF status ON app.claim
  FOR EACH ROW WHEN (NEW.status IS DISTINCT FROM OLD.status) EXECUTE FUNCTION app.claim_after_status();

-- 자식 행 공통: 청구가 draft일 때만 내용이 바뀐다(DEFINER: 호출자 RLS와 무관하게 청구 상태를 읽는다)
CREATE FUNCTION app.assert_claim_draft(p_claim uuid, p_what text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE s app.claim_status;
BEGIN
  SELECT status INTO s FROM app.claim WHERE id = p_claim;
  IF s IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION '%: claim % is % (only draft can be edited)', p_what, p_claim, s; END IF;
END $$;

CREATE FUNCTION app.claim_owner(p_claim uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS
  $$ SELECT owner_user_id FROM app.claim WHERE id = p_claim $$;

CREATE FUNCTION app.claim_party_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE r record;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  PERFORM app.assert_claim_draft(r.claim_id, 'claim_party');
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF NEW.rrn_enc IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.rrn_enc IS DISTINCT FROM OLD.rrn_enc) THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.rrn_enc), NEW.tenant_id, app.claim_owner(NEW.claim_id), 'claim_party.rrn_enc');
  END IF;
  IF NEW.id_card_enc IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.id_card_enc IS DISTINCT FROM OLD.id_card_enc) THEN
    PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.id_card_enc), NEW.tenant_id, app.claim_owner(NEW.claim_id), 'claim_party.id_card_enc');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER claim_party_guard BEFORE INSERT OR UPDATE OR DELETE ON app.claim_party
  FOR EACH ROW EXECUTE FUNCTION app.claim_party_guard();

-- 대상: 추가·삭제·내용 변경은 draft에서만, 상태는 전이 표대로(전송 진행은 청구 상태와 무관하게 대상별로 움직인다)
CREATE FUNCTION app.claim_target_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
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
  IF NEW.form_layout_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM ref.claim_form_layout l JOIN app.claim c ON c.template_id = l.template_id
        WHERE l.id = NEW.form_layout_id AND c.id = NEW.claim_id AND l.status = 'published'
          AND (l.insurer_id IS NULL OR l.insurer_id = NEW.insurer_id)) THEN
    RAISE EXCEPTION 'form layout % does not fit this claim/insurer', NEW.form_layout_id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER claim_target_guard BEFORE INSERT OR UPDATE OR DELETE ON app.claim_target
  FOR EACH ROW EXECUTE FUNCTION app.claim_target_guard();

-- 첨부: draft에서만, 파일 소유자 = 청구 소유자, 살아 있는 첨부 합계 50장(동시 추가는 청구 단위 advisory lock으로 직렬화)
CREATE FUNCTION app.claim_attachment_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE total int;
BEGIN
  PERFORM app.assert_claim_draft(NEW.claim_id, 'claim_attachment');
  IF TG_OP = 'UPDATE' AND (NEW.claim_id <> OLD.claim_id OR NEW.file_id <> OLD.file_id OR NEW.page_count <> OLD.page_count) THEN
    RAISE EXCEPTION 'claim_attachment claim/file/page_count are immutable';
  END IF;
  IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM app.file_object f WHERE f.id = NEW.file_id
                                       AND f.owner_user_id = app.claim_owner(NEW.claim_id) AND f.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'attachment file % is not a live file of the claim owner', NEW.file_id;
  END IF;
  IF NEW.deleted_at IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('claim_attachment:' || NEW.claim_id::text, 0));
    SELECT COALESCE(sum(page_count), 0) INTO total FROM app.claim_attachment
     WHERE claim_id = NEW.claim_id AND deleted_at IS NULL AND id <> NEW.id;
    IF total + NEW.page_count > 50 THEN
      RAISE EXCEPTION 'claim attachments exceed 50 pages (% + %)', total, NEW.page_count USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER claim_attachment_guard BEFORE INSERT OR UPDATE ON app.claim_attachment
  FOR EACH ROW EXECUTE FUNCTION app.claim_attachment_guard();

-- 서명 링크 상태: pending→opened→submitted, pending|opened→expired|revoked|locked (종착)
CREATE FUNCTION app.signature_request_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND (OLD.status, NEW.status) NOT IN (
       ('pending','opened'), ('opened','submitted'), ('pending','expired'), ('opened','expired'),
       ('pending','revoked'), ('opened','revoked'), ('pending','locked'), ('opened','locked')) THEN
    RAISE EXCEPTION 'signature_request transition % -> % not allowed', OLD.status, NEW.status;
  END IF;
  IF NEW.claim_id <> OLD.claim_id OR NEW.roles <> OLD.roles OR NEW.created_by <> OLD.created_by THEN
    RAISE EXCEPTION 'signature_request identity is immutable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER signature_request_transition BEFORE UPDATE ON app.signature_request
  FOR EACH ROW EXECUTE FUNCTION app.signature_request_transition();

-- 서명: 청구가 서명 받는 중(draft·awaiting_signature)일 때만, 이미지·획 = 청구 소유자 키. 이후 불변(무효화 표시만 bz_owner)
CREATE FUNCTION app.signature_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE s app.claim_status; o uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT status, owner_user_id INTO s, o FROM app.claim WHERE id = NEW.claim_id;
    IF s NOT IN ('draft','awaiting_signature') THEN RAISE EXCEPTION 'claim % is % (cannot sign)', NEW.claim_id, s; END IF;
    IF NOT EXISTS (SELECT 1 FROM app.file_object f WHERE f.id = NEW.image_file_id AND f.owner_user_id = o AND f.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'signature image % is not a live file of the claim owner', NEW.image_file_id;
    END IF;
    IF NEW.stroke_enc IS NOT NULL THEN
      PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.stroke_enc), NEW.tenant_id, o, 'signature.stroke_enc');
    END IF;
    IF NEW.invalidated_at IS NOT NULL THEN RAISE EXCEPTION 'signature cannot be inserted invalidated'; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'signature is immutable';
END $$;
CREATE TRIGGER signature_guard BEFORE INSERT ON app.signature
  FOR EACH ROW EXECUTE FUNCTION app.signature_guard();

CREATE FUNCTION app.signature_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- 허용: 청구 무효화 트리거(bz_owner)가 invalidated_at 을 한 번 채우는 것. 파기 잡의 DELETE는 TASK-084에서 정한다.
  IF TG_OP = 'UPDATE' AND current_user = 'bz_owner' AND OLD.invalidated_at IS NULL AND NEW.invalidated_at IS NOT NULL
     AND (to_jsonb(NEW) - 'invalidated_at') = (to_jsonb(OLD) - 'invalidated_at') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'signature is immutable';
END $$;
CREATE TRIGGER signature_immutable BEFORE UPDATE OR DELETE ON app.signature
  FOR EACH ROW EXECUTE FUNCTION app.signature_immutable();

CREATE FUNCTION app.claim_history_immutable() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION 'claim_status_history is append-only'; END $$;
CREATE TRIGGER claim_history_immutable BEFORE UPDATE ON app.claim_status_history
  FOR EACH ROW EXECUTE FUNCTION app.claim_history_immutable();

-- ───────── RLS ─────────
ALTER TABLE app.tenant_counter       ENABLE ROW LEVEL SECURITY; ALTER TABLE app.tenant_counter       FORCE ROW LEVEL SECURITY;
ALTER TABLE app.claim                ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim                FORCE ROW LEVEL SECURITY;
ALTER TABLE app.claim_party          ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim_party          FORCE ROW LEVEL SECURITY;
ALTER TABLE app.claim_target         ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim_target         FORCE ROW LEVEL SECURITY;
ALTER TABLE app.claim_attachment     ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim_attachment     FORCE ROW LEVEL SECURITY;
ALTER TABLE app.signature_request    ENABLE ROW LEVEL SECURITY; ALTER TABLE app.signature_request    FORCE ROW LEVEL SECURITY;
ALTER TABLE app.signature            ENABLE ROW LEVEL SECURITY; ALTER TABLE app.signature            FORCE ROW LEVEL SECURITY;
ALTER TABLE app.claim_status_history ENABLE ROW LEVEL SECURITY; ALTER TABLE app.claim_status_history FORCE ROW LEVEL SECURITY;

-- 첨부·서명 트리거(DEFINER, bz_owner)가 파일 소유자를 확인한다(0005 file_object에 읽기 정책 추가)
CREATE POLICY internal_read ON app.file_object FOR SELECT TO bz_owner USING (true);

CREATE POLICY tenant_isolation ON app.tenant_counter
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY internal_counter ON app.tenant_counter TO bz_owner USING (true) WITH CHECK (true);   -- claim_before_insert 전용

CREATE POLICY tenant_isolation ON app.claim
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_scope_read ON app.claim AS RESTRICTIVE FOR SELECT TO bz_app USING (app.owner_visible(owner_user_id));
CREATE POLICY owner_scope_ins  ON app.claim AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  app.owner_writable(owner_user_id) AND created_by_user_id = app.current_user_id()
  AND (insured_customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer c
         WHERE c.id = claim.insured_customer_id AND c.owner_user_id = claim.owner_user_id))
  AND (reclaim_of_id IS NULL OR EXISTS (SELECT 1 FROM app.claim p
         WHERE p.id = claim.reclaim_of_id AND p.owner_user_id = claim.owner_user_id)));
CREATE POLICY owner_scope_upd  ON app.claim AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.owner_writable(owner_user_id))
  WITH CHECK (app.owner_writable(owner_user_id) AND (insured_customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer c
         WHERE c.id = claim.insured_customer_id AND c.owner_user_id = claim.owner_user_id)));
CREATE POLICY owner_only_crypto ON app.claim AS RESTRICTIVE TO bz_crypto
  USING (owner_user_id = app.current_user_id()) WITH CHECK (owner_user_id = app.current_user_id());
CREATE POLICY internal_read ON app.claim FOR SELECT TO bz_owner USING (true);

-- 자식: 부모 청구가 보이면 보이고, 부모 청구를 쓸 수 있으면 쓴다
CREATE POLICY tenant_isolation ON app.claim_party
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.claim_party AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_party.claim_id));
CREATE POLICY via_claim_ins ON app.claim_party AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_party.claim_id AND app.owner_writable(c.owner_user_id))
  AND (customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer cu JOIN app.claim c ON c.id = claim_party.claim_id
         WHERE cu.id = claim_party.customer_id AND cu.owner_user_id = c.owner_user_id)));
CREATE POLICY via_claim_upd ON app.claim_party AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_party.claim_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer cu JOIN app.claim c ON c.id = claim_party.claim_id
         WHERE cu.id = claim_party.customer_id AND cu.owner_user_id = c.owner_user_id));
CREATE POLICY via_claim_del ON app.claim_party AS RESTRICTIVE FOR DELETE TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_party.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY owner_only_crypto ON app.claim_party AS RESTRICTIVE FOR SELECT TO bz_crypto USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_party.claim_id));

CREATE POLICY tenant_isolation ON app.claim_target
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.claim_target AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id));
CREATE POLICY via_claim_write ON app.claim_target AS RESTRICTIVE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY owner_only_crypto ON app.claim_target AS RESTRICTIVE TO bz_crypto
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id))
  WITH CHECK (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_target.claim_id));

CREATE POLICY tenant_isolation ON app.claim_attachment
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.claim_attachment AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id));
CREATE POLICY via_claim_write ON app.claim_attachment AS RESTRICTIVE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY owner_only_crypto ON app.claim_attachment AS RESTRICTIVE FOR SELECT TO bz_crypto USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_attachment.claim_id));
CREATE POLICY internal_read ON app.claim_attachment FOR SELECT TO bz_owner USING (true);

CREATE POLICY tenant_isolation ON app.signature_request
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.signature_request AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = signature_request.claim_id));
CREATE POLICY via_claim_ins ON app.signature_request AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  created_by = app.current_user_id()
  AND EXISTS (SELECT 1 FROM app.claim c WHERE c.id = signature_request.claim_id AND app.owner_writable(c.owner_user_id)));
-- 설계사 쪽 수정은 회수·만료·잠금 표시만. 고객 쪽(열람·2차 확인·제출)은 TASK-075의 DEFINER 함수가 한다(D-031 규칙 2·3).
CREATE POLICY via_claim_upd ON app.signature_request AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.claim c WHERE c.id = signature_request.claim_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (status IN ('revoked','expired','locked'));
CREATE POLICY internal_revoke ON app.signature_request TO bz_owner USING (true) WITH CHECK (true);

CREATE POLICY tenant_isolation ON app.signature
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.signature AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = signature.claim_id));
-- 앱이 직접 넣는 것은 대면 서명만. 비대면 서명은 링크 검증을 거친 DEFINER 함수(TASK-075)가 넣는다.
CREATE POLICY in_person_ins ON app.signature AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  method = 'in_person'
  AND EXISTS (SELECT 1 FROM app.claim c WHERE c.id = signature.claim_id AND app.owner_writable(c.owner_user_id)));
CREATE POLICY owner_only_crypto ON app.signature AS RESTRICTIVE FOR SELECT TO bz_crypto USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = signature.claim_id));
CREATE POLICY internal_invalidate ON app.signature TO bz_owner USING (true) WITH CHECK (true);

CREATE POLICY tenant_isolation ON app.claim_status_history
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_claim_read ON app.claim_status_history AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.claim c WHERE c.id = claim_status_history.claim_id));
CREATE POLICY internal_append ON app.claim_status_history FOR INSERT TO bz_owner WITH CHECK (true);

-- ───────── 열 단위 GRANT (§4-1: bz_app은 *_enc SELECT 불가) ─────────
GRANT SELECT ON ref.claim_template, ref.claim_form_layout, ref.claim_status_transition, ref.claim_target_transition
  TO bz_app, bz_crypto, bz_jobs, bz_operator;

GRANT SELECT (id, tenant_id, owner_user_id, created_by_user_id, claim_no, line, template_id, status, sign_mode, source,
              reclaim_of_id, insured_customer_id, insured_name, accident_type, accident_date, values, payment_type, bank_code,
              notice_recipient, commitment_hash, memo, paid_amount_krw, paid_at, submitted_at, completed_at, retention_until,
              version, created_at, updated_at, deleted_at)
  ON app.claim TO bz_app, bz_jobs;
GRANT INSERT (id, tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, source, reclaim_of_id,
              insured_customer_id, insured_name, accident_type, accident_date, values, values_enc, payment_type, bank_code,
              account_enc, notice_recipient, memo)
  ON app.claim TO bz_app;
GRANT UPDATE (status, line, template_id, sign_mode, insured_customer_id, insured_name, accident_type, accident_date, values,
              values_enc, payment_type, bank_code, account_enc, notice_recipient, commitment_hash, memo, paid_amount_krw,
              paid_at, deleted_at)
  ON app.claim TO bz_app;
GRANT SELECT ON app.claim TO bz_crypto;
GRANT UPDATE (status) ON app.claim TO bz_crypto, bz_jobs;   -- document_ready(crypto) / 대상 집계(jobs)

GRANT SELECT (id, tenant_id, claim_id, role, same_as_role, customer_id, name, rrn_front6, rrn_back1, phone, job_code, job_text,
              workplace, address, relation_code, id_card_type, extra, created_at, updated_at)
  ON app.claim_party TO bz_app;
GRANT INSERT (id, tenant_id, claim_id, role, same_as_role, customer_id, name, rrn_front6, rrn_back1, rrn_enc, phone, job_code,
              job_text, workplace, address, relation_code, id_card_type, id_card_enc, extra)
  ON app.claim_party TO bz_app;
GRANT UPDATE (same_as_role, customer_id, name, rrn_front6, rrn_back1, rrn_enc, phone, job_code, job_text, workplace, address,
              relation_code, id_card_type, id_card_enc, extra)
  ON app.claim_party TO bz_app;
GRANT DELETE ON app.claim_party TO bz_app;
GRANT SELECT ON app.claim_party TO bz_crypto;

GRANT SELECT ON app.claim_target TO bz_app, bz_crypto, bz_jobs;
GRANT INSERT (id, tenant_id, claim_id, seq, insurer_id, form_layout_id, fax_number_snapshot, is_group_insurance)
  ON app.claim_target TO bz_app;
GRANT UPDATE (seq, form_layout_id, fax_number_snapshot, is_group_insurance, status) ON app.claim_target TO bz_app;
GRANT UPDATE (status) ON app.claim_target TO bz_crypto, bz_jobs;
GRANT DELETE ON app.claim_target TO bz_app;

GRANT SELECT ON app.claim_attachment TO bz_app, bz_crypto;
GRANT INSERT (id, tenant_id, claim_id, file_id, kind, page_order, image_mode, page_count, uploaded_by)
  ON app.claim_attachment TO bz_app;
GRANT UPDATE (kind, page_order, image_mode, deleted_at) ON app.claim_attachment TO bz_app;

GRANT SELECT (id, tenant_id, claim_id, roles, second_factor, attempts, max_attempts, verified_at, status, recipient_phone_last4,
              sent_count, last_sent_at, expires_at, opened_at, submitted_at, created_by, created_at)
  ON app.signature_request TO bz_app;
GRANT INSERT (id, tenant_id, claim_id, token_hash, roles, second_factor, recipient_phone_last4, expires_at, created_by)
  ON app.signature_request TO bz_app;
GRANT UPDATE (status) ON app.signature_request TO bz_app;

GRANT SELECT (id, tenant_id, claim_id, party_role, signer_name, method, signature_request_id, image_file_id, preview_sha256,
              commitment_sha256, consent_document_ids, ip, user_agent, device, signed_at, invalidated_at, created_at)
  ON app.signature TO bz_app;
GRANT INSERT (id, tenant_id, claim_id, party_role, signer_name, method, image_file_id, stroke_enc, preview_sha256,
              consent_document_ids, ip, user_agent, device, signed_at)
  ON app.signature TO bz_app;
GRANT SELECT ON app.signature TO bz_crypto;

GRANT SELECT ON app.claim_status_history TO bz_app;

-- ───────── 함수 EXECUTE ─────────
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA ref FROM PUBLIC;
-- claim_before_update는 INVOKER(current_user로 crypto 전용 전이 판정)라 호출 역할이 검사 함수를 실행할 수 있어야 한다.
-- 두 함수 모두 판정만 하고(쓰기 없음) 호출자가 이미 볼 수 있는 범위(같은 테넌트 DEK·게시 템플릿) 밖을 알려주지 않는다.
GRANT EXECUTE ON FUNCTION app.assert_dek_owner(uuid, uuid, uuid, text), app.assert_published_template(uuid, app.insurance_line)
  TO bz_app, bz_crypto, bz_jobs;

-- ───────── 소유자 = bz_owner (0002~0006과 같은 블록) ─────────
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
