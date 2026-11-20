-- M8 billing: 요금제·구독·사용량 계량·청구서 (schema.md §3-8, D-001b, D-034, TASK-080 DB 부분)
-- M7(전송)은 N19 결정 대기라 건너뛰고 번호를 이어 붙인다(§7 '파일 번호는 구현이 순서대로'). M8은 M7 테이블에 의존하지 않는다.
-- D-034(N6 결정 전 임시 규칙)를 DB로 강제한다:
--  · 사용량은 원가 분석용 계량. append-only, 음수 = 환불, period = 그 달 1일, 멱등 키 유일
--  · 팩스 멱등 키는 fax:<tenant>:<접수번호> / fax-refund:<tenant>:<접수번호> — 키의 tenant가 행의 tenant와 같고 번호가 비지 않아야
--  · 청구서는 draft로만 생기고 발행(issued)·결제(paid)로 갈 수 없다(취소 void만). N6 결정 후 이 트리거를 연다
-- 쓰기 주체: 계량·청구서 초안 = 배치(bz_jobs), 구독·청구서 취소 = 운영자(bz_operator). 앱(bz_app)은 owner·admin 열람만.

CREATE TABLE ref.plan (
  id text PRIMARY KEY,
  name text NOT NULL,
  billing_kind text NOT NULL CHECK (billing_kind IN ('monthly_subscription','solution_contract')),
  monthly_price_krw bigint CHECK (monthly_price_krw IS NULL OR monthly_price_krw >= 0),
  included jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(included) = 'object'),            -- [N6 잔여] 비면 무제한(D-034)
  overage_price_krw jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(overage_price_krw) = 'object'),
  seat_limit smallint CHECK (seat_limit IS NULL OR seat_limit >= 1), active boolean NOT NULL DEFAULT true,
  CHECK (billing_kind <> 'monthly_subscription' OR monthly_price_krw IS NOT NULL)
);

CREATE TABLE app.subscription (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  plan_id text NOT NULL REFERENCES ref.plan(id),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','canceled')),
  current_period_start date NOT NULL, current_period_end date NOT NULL,
  cancel_at date, pg_billing_key_ref text,       -- PG 측 참조(빌링키 원문 아님). 월 구독 전용
  contract_no text,
  limits_override jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(limits_override) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (current_period_end > current_period_start)
);
CREATE UNIQUE INDEX sub_one_live ON app.subscription(tenant_id) WHERE status IN ('trialing','active','past_due');

CREATE TABLE app.usage_record (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  kind app.usage_kind NOT NULL,
  qty numeric(12,3) NOT NULL CHECK (qty <> 0),
  unit_cost_krw numeric(10,2) CHECK (unit_cost_krw IS NULL OR unit_cost_krw >= 0),
  ref_type text, ref_id uuid,
  period date NOT NULL CHECK (extract(day FROM period) = 1),
  idempotency_key text NOT NULL UNIQUE CHECK (btrim(idempotency_key) <> ''),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  -- D-034: 팩스 키는 행의 테넌트를 담고 번호가 비지 않는다. 환불 키는 음수, 전달 키는 양수.
  CHECK (idempotency_key NOT LIKE 'fax:%' OR (split_part(idempotency_key, ':', 2) = tenant_id::text
         AND btrim(substr(idempotency_key, length('fax:' || tenant_id::text || ':') + 1)) <> '' AND kind = 'fax_page' AND qty > 0)),
  CHECK (idempotency_key NOT LIKE 'fax-refund:%' OR (split_part(idempotency_key, ':', 2) = tenant_id::text
         AND btrim(substr(idempotency_key, length('fax-refund:' || tenant_id::text || ':') + 1)) <> '' AND kind = 'fax_page' AND qty < 0))
);
CREATE INDEX usage_period ON app.usage_record(tenant_id, period, kind);

CREATE TABLE app.invoice (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  period date NOT NULL CHECK (extract(day FROM period) = 1),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array'),
  subtotal_krw bigint NOT NULL CHECK (subtotal_krw >= 0), vat_krw bigint NOT NULL CHECK (vat_krw >= 0),
  total_krw bigint NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','paid','void')),
  pg_payment_ref text, issued_at timestamptz, paid_at timestamptz,
  UNIQUE (tenant_id, period),
  CHECK (total_krw = subtotal_krw + vat_krw)
);

-- ───────── 규칙 트리거 ─────────
CREATE FUNCTION app.usage_record_append_only() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION 'usage_record is append-only (refund = a negative row)'; END $$;
CREATE TRIGGER usage_record_append_only BEFORE UPDATE OR DELETE ON app.usage_record
  FOR EACH ROW EXECUTE FUNCTION app.usage_record_append_only();

-- D-034: N6 결정 전에는 draft 생성과 draft → void만. 금액·내역은 draft에서만 다시 계산해 바꾼다.
CREATE FUNCTION app.invoice_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'invoice cannot be deleted (void it)'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' OR NEW.issued_at IS NOT NULL OR NEW.paid_at IS NOT NULL OR NEW.pg_payment_ref IS NOT NULL THEN
      RAISE EXCEPTION 'invoice must be created as draft (D-034: issuing is disabled until N6)';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.period <> OLD.period THEN RAISE EXCEPTION 'invoice tenant/period are immutable'; END IF;
  IF NEW.status <> OLD.status AND NOT (OLD.status = 'draft' AND NEW.status = 'void') THEN
    RAISE EXCEPTION 'invoice transition % -> % is disabled (D-034: draft -> void only until N6)', OLD.status, NEW.status;
  END IF;
  IF OLD.status <> 'draft' AND (NEW.lines IS DISTINCT FROM OLD.lines OR NEW.subtotal_krw <> OLD.subtotal_krw
                                OR NEW.vat_krw <> OLD.vat_krw OR NEW.total_krw <> OLD.total_krw) THEN
    RAISE EXCEPTION 'invoice amounts can change only in draft';
  END IF;
  IF NEW.issued_at IS NOT NULL OR NEW.paid_at IS NOT NULL OR NEW.pg_payment_ref IS NOT NULL THEN
    RAISE EXCEPTION 'invoice issuing/payment fields are disabled until N6 (D-034)';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoice_guard BEFORE INSERT OR UPDATE OR DELETE ON app.invoice
  FOR EACH ROW EXECUTE FUNCTION app.invoice_guard();

-- ───────── RLS ─────────
ALTER TABLE app.subscription ENABLE ROW LEVEL SECURITY; ALTER TABLE app.subscription FORCE ROW LEVEL SECURITY;
ALTER TABLE app.usage_record ENABLE ROW LEVEL SECURITY; ALTER TABLE app.usage_record FORCE ROW LEVEL SECURITY;
ALTER TABLE app.invoice      ENABLE ROW LEVEL SECURITY; ALTER TABLE app.invoice      FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON app.subscription
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.usage_record
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.invoice
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

-- 앱: 테넌트 owner·admin만 열람(요금·사용량은 관리 정보)
CREATE POLICY admin_read ON app.subscription AS RESTRICTIVE FOR SELECT TO bz_app USING (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_read ON app.usage_record AS RESTRICTIVE FOR SELECT TO bz_app USING (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_read ON app.invoice      AS RESTRICTIVE FOR SELECT TO bz_app USING (app.current_role() IN ('owner','admin'));

-- 운영자: 테넌트·구독·사용량만 교차 테넌트 조회(schema §4), 구독 관리·청구서 취소
CREATE POLICY operator_all  ON app.subscription TO bz_operator USING (true) WITH CHECK (true);
CREATE POLICY operator_read ON app.usage_record FOR SELECT TO bz_operator USING (true);
CREATE POLICY operator_read ON app.invoice      FOR SELECT TO bz_operator USING (true);
CREATE POLICY operator_void ON app.invoice      FOR UPDATE TO bz_operator USING (true) WITH CHECK (status = 'void');

-- ───────── GRANT ─────────
GRANT SELECT ON ref.plan TO bz_app, bz_crypto, bz_jobs, bz_operator;

GRANT SELECT (id, tenant_id, plan_id, status, current_period_start, current_period_end, cancel_at, contract_no, limits_override,
              created_at) ON app.subscription TO bz_app;
GRANT SELECT ON app.subscription TO bz_jobs, bz_operator;
GRANT INSERT (tenant_id, plan_id, status, current_period_start, current_period_end, cancel_at, pg_billing_key_ref, contract_no,
              limits_override) ON app.subscription TO bz_operator;
GRANT UPDATE (plan_id, status, current_period_start, current_period_end, cancel_at, pg_billing_key_ref, contract_no,
              limits_override) ON app.subscription TO bz_operator;

GRANT SELECT ON app.usage_record TO bz_app, bz_jobs, bz_operator;
GRANT INSERT (tenant_id, kind, qty, unit_cost_krw, ref_type, ref_id, period, idempotency_key, occurred_at)
  ON app.usage_record TO bz_jobs;

GRANT SELECT ON app.invoice TO bz_app, bz_jobs, bz_operator;
GRANT INSERT (tenant_id, period, lines, subtotal_krw, vat_krw, total_krw) ON app.invoice TO bz_jobs;
GRANT UPDATE (lines, subtotal_krw, vat_krw, total_krw) ON app.invoice TO bz_jobs;
GRANT UPDATE (status) ON app.invoice TO bz_operator;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

-- ───────── 소유자 = bz_owner (0002~0008과 같은 블록) ─────────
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
