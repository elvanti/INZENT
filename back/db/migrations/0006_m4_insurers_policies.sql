-- M4 insurers_policies: 보험사 마스터·업권별 청구 접수 정보·보험내역(증권) (schema.md §3-4, TASK-052 마이그레이션 부분)
-- 보험사 데이터는 data/ 시드 import 잡(TASK-050·052 후반)이 채운다. 운영자 콘솔은 팩스번호 등 접수 정보만 고친다(D-017, TASK-053).
-- 보험내역은 고객을 따른다: 고객이 보이는 사람에게만 보이고, 고객을 쓸 수 있는 사람만 쓴다(schema §4 "policy(→customer 소유자)").

CREATE TABLE ref.insurer (
  id smallint PRIMARY KEY, code text UNIQUE NOT NULL, name text NOT NULL, short_name text NOT NULL,
  logo_key text, active boolean NOT NULL DEFAULT true
);
CREATE TABLE ref.insurer_line (                -- 업권별 청구 접수 정보 (F07)
  insurer_id smallint NOT NULL REFERENCES ref.insurer(id),
  line app.insurance_line NOT NULL,
  claim_fax_number text CHECK (claim_fax_number IS NULL OR claim_fax_number ~ '^[0-9]{8,12}$'),  -- 미확인이면 NULL
  is_virtual_fax boolean NOT NULL DEFAULT false,
  fax_unsupported_since date,
  supports_group_insurance boolean NOT NULL DEFAULT false,
  claim_limit_note text,
  source_url text, verified_at date,            -- 데이터 출처·검증일
  PRIMARY KEY (insurer_id, line),
  CHECK (claim_fax_number IS NULL OR verified_at IS NOT NULL)   -- 팩스번호는 검증일과 함께만 둔다
);

CREATE TABLE app.policy (                       -- D-005: 보장 항목 하위 테이블은 후순위
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  insurer_id smallint REFERENCES ref.insurer(id),
  line app.insurance_line,
  product_name text NOT NULL CHECK (char_length(product_name) BETWEEN 1 AND 200),
  policy_number text,
  contractor_customer_id uuid, contractor_name text,
  insured_customer_id    uuid, insured_name text,
  premium_krw bigint CHECK (premium_krw >= 0),   -- D-033: 월 보험료로 가정. premium_cycle은 N40 대기
  contract_date date,
  end_term_code text, end_term_text text,
  payment_term_code text, payment_term_text text,
  certificate_file_id uuid,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, contractor_customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, insured_customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, certificate_file_id) REFERENCES app.file_object(tenant_id, id)
);
CREATE INDEX policy_customer ON app.policy(tenant_id, customer_id) WHERE deleted_at IS NULL;

CREATE FUNCTION app.policy_bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER policy_bump_version BEFORE UPDATE ON app.policy
  FOR EACH ROW EXECUTE FUNCTION app.policy_bump_version();

-- ───────── RLS ─────────
ALTER TABLE app.policy ENABLE ROW LEVEL SECURITY; ALTER TABLE app.policy FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.policy
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY via_customer_read ON app.policy AS RESTRICTIVE FOR SELECT TO bz_app USING (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = policy.customer_id));
-- 쓰기: 주 고객을 쓸 수 있어야 하고, 계약자·피보험자·증권 파일도 같은 사람이 쓸 수 있는 것만 연결한다
-- (남의 고객·남의 파일을 끌어다 붙여 그 존재·이름을 추론하는 경로 차단)
CREATE POLICY via_customer_ins ON app.policy AS RESTRICTIVE FOR INSERT TO bz_app WITH CHECK (
  EXISTS (SELECT 1 FROM app.customer c WHERE c.id = policy.customer_id AND app.owner_writable(c.owner_user_id))
  AND (contractor_customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer c
         WHERE c.id = policy.contractor_customer_id AND app.owner_writable(c.owner_user_id)))
  AND (insured_customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer c
         WHERE c.id = policy.insured_customer_id AND app.owner_writable(c.owner_user_id)))
  AND (certificate_file_id IS NULL OR EXISTS (SELECT 1 FROM app.file_object f
         WHERE f.id = policy.certificate_file_id AND app.owner_writable(f.owner_user_id))));
CREATE POLICY via_customer_upd ON app.policy AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (EXISTS (SELECT 1 FROM app.customer c WHERE c.id = policy.customer_id AND app.owner_writable(c.owner_user_id)))
  WITH CHECK (
    EXISTS (SELECT 1 FROM app.customer c WHERE c.id = policy.customer_id AND app.owner_writable(c.owner_user_id))
    AND (contractor_customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer c
           WHERE c.id = policy.contractor_customer_id AND app.owner_writable(c.owner_user_id)))
    AND (insured_customer_id IS NULL OR EXISTS (SELECT 1 FROM app.customer c
           WHERE c.id = policy.insured_customer_id AND app.owner_writable(c.owner_user_id)))
    AND (certificate_file_id IS NULL OR EXISTS (SELECT 1 FROM app.file_object f
           WHERE f.id = policy.certificate_file_id AND app.owner_writable(f.owner_user_id))));

-- ───────── GRANT ─────────
GRANT SELECT ON ref.insurer, ref.insurer_line TO bz_app, bz_crypto, bz_jobs, bz_operator;
-- 운영자 콘솔: 접수 정보만 수정(D-017). 보험사 추가·삭제는 시드 import(마이그레이션 실행 역할)
GRANT UPDATE (claim_fax_number, is_virtual_fax, fax_unsupported_since, supports_group_insurance, claim_limit_note,
              source_url, verified_at) ON ref.insurer_line TO bz_operator;

GRANT SELECT ON app.policy TO bz_app;
GRANT INSERT (id, tenant_id, customer_id, insurer_id, line, product_name, policy_number, contractor_customer_id,
              contractor_name, insured_customer_id, insured_name, premium_krw, contract_date, end_term_code, end_term_text,
              payment_term_code, payment_term_text, certificate_file_id) ON app.policy TO bz_app;
GRANT UPDATE (insurer_id, line, product_name, policy_number, contractor_customer_id, contractor_name, insured_customer_id,
              insured_name, premium_krw, contract_date, end_term_code, end_term_text, payment_term_code, payment_term_text,
              certificate_file_id, deleted_at) ON app.policy TO bz_app;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0002~0005와 같은 블록) ─────────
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
