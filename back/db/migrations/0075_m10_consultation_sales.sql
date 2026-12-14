-- 상담 기록·실적 계약(2026-12-14). 엔진만 있던 상담 기록·일정·실적·유지율을 화면으로 열면서 저장할 곳을 만든다.
--  · app.consultation: 영업 7단계 상담(packages/shared consultations). 미등록(가망) 고객이면 customer_id 없이 이름·연락처만 둔다.
--    상담 일시는 시간대 없는 현지 시각(timestamp)이다. 엔진도 'YYYY-MM-DDTHH:mm' 으로 다룬다.
--  · app.sales_contract: 설계사 실적 계약(packages/shared performance). 고객의 보유 보험(app.policy)과 따로 둔다:
--    policy 에는 다른 설계사가 판 기존 보험도 들어 있어 실적·유지율에 섞을 수 없다(0058 의 retention_rate 를 끈 이유).
--    유지율은 낸 회차(paid_installments)로 계산한다(13·25회차, 보험료 기준은 화면 몫).
--  · 가시성·쓰기는 고객(0005 owner_scope)과 같다: 담당 설계사 본인·owner·admin·배정 assistant 가 보고, 본인·배정 assistant 만 쓴다.
--    고객을 이으면 그 고객의 담당 설계사가 상담·계약의 설계사와 같아야 한다. 지우기는 deleted_at(행 DELETE 권한 없음).
-- 0000–0074 는 고치지 않는다.

CREATE FUNCTION app.row_bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
ALTER FUNCTION app.row_bump_version() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.row_bump_version() FROM PUBLIC;

-- 고객을 잇는다면 그 고객의 담당 설계사가 p_planner 여야 한다(호출자 권한 = 고객 RLS 도 같이 본다)
CREATE FUNCTION app.customer_of_planner(p_customer uuid, p_planner uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT p_customer IS NULL OR EXISTS (
    SELECT 1 FROM app.customer c WHERE c.id = p_customer AND c.owner_user_id = p_planner) $$;
ALTER FUNCTION app.customer_of_planner(uuid, uuid) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.customer_of_planner(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.customer_of_planner(uuid, uuid) TO bz_app;

-- ───────── 상담 기록 ─────────
CREATE TABLE app.consultation (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES app.tenant(id),
  planner_user_id    uuid NOT NULL,
  customer_id        uuid,
  customer_name      text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 50),
  phone              text CHECK (phone ~ '^0[0-9]{8,10}$'),
  stage              text NOT NULL CHECK (stage IN ('phone', 'first_meeting', 'info_gathering', 'proposal', 'contract',
                                                    'policy_delivery', 'other')),
  status             text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'done', 'canceled')),
  at                 timestamp NOT NULL,
  memo               text NOT NULL DEFAULT '' CHECK (char_length(memo) <= 4000),
  place_address      text CHECK (char_length(place_address) BETWEEN 1 AND 200),
  place_detail       text CHECK (char_length(place_detail) BETWEEN 1 AND 200),
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  version            int NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  UNIQUE (tenant_id, id),
  CHECK (place_detail IS NULL OR place_address IS NOT NULL),
  FOREIGN KEY (tenant_id, planner_user_id) REFERENCES app.membership(tenant_id, user_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id)
);
CREATE INDEX consultation_planner_at ON app.consultation(tenant_id, planner_user_id, at) WHERE deleted_at IS NULL;
CREATE INDEX consultation_customer ON app.consultation(tenant_id, customer_id) WHERE deleted_at IS NULL AND customer_id IS NOT NULL;
ALTER TABLE app.consultation OWNER TO bz_owner;
CREATE TRIGGER consultation_bump_version BEFORE UPDATE ON app.consultation
  FOR EACH ROW EXECUTE FUNCTION app.row_bump_version();

ALTER TABLE app.consultation ENABLE ROW LEVEL SECURITY; ALTER TABLE app.consultation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.consultation
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_scope_read ON app.consultation AS RESTRICTIVE FOR SELECT TO bz_app
  USING (app.owner_visible(planner_user_id));
CREATE POLICY owner_scope_ins ON app.consultation AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.owner_writable(planner_user_id) AND created_by_user_id = app.current_user_id()
              AND app.customer_of_planner(customer_id, planner_user_id));
CREATE POLICY owner_scope_upd ON app.consultation AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.owner_writable(planner_user_id))
  WITH CHECK (app.owner_writable(planner_user_id) AND app.customer_of_planner(customer_id, planner_user_id));

GRANT SELECT (id, tenant_id, planner_user_id, customer_id, customer_name, phone, stage, status, at, memo, place_address,
              place_detail, created_by_user_id, version, created_at, updated_at, deleted_at) ON app.consultation TO bz_app;
GRANT INSERT (id, tenant_id, planner_user_id, customer_id, customer_name, phone, stage, status, at, memo, place_address,
              place_detail, created_by_user_id) ON app.consultation TO bz_app;
GRANT UPDATE (customer_id, customer_name, phone, stage, status, at, memo, place_address, place_detail, deleted_at)
  ON app.consultation TO bz_app;

-- ───────── 실적 계약 ─────────
CREATE TABLE app.sales_contract (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL REFERENCES app.tenant(id),
  planner_user_id    uuid NOT NULL,
  customer_id        uuid,
  status             text NOT NULL CHECK (status IN ('planned', 'dropped', 'in_force', 'lapsed', 'terminated')),
  monthly_premium    bigint NOT NULL CHECK (monthly_premium BETWEEN 0 AND 100000000),
  expected_date      date,
  contract_date      date,
  first_paid_date    date,
  paid_installments  int NOT NULL DEFAULT 0 CHECK (paid_installments BETWEEN 0 AND 1200),
  insurer_name       text CHECK (char_length(insurer_name) BETWEEN 1 AND 100),
  product_name       text CHECK (char_length(product_name) BETWEEN 1 AND 200),
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  version            int NOT NULL DEFAULT 1,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  UNIQUE (tenant_id, id),
  -- 예정·무산은 예정일, 성립(유지·실효·해지)은 계약일이 있어야 월 실적에 놓인다
  CHECK (status NOT IN ('planned', 'dropped') OR expected_date IS NOT NULL),
  CHECK (status NOT IN ('in_force', 'lapsed', 'terminated') OR contract_date IS NOT NULL),
  CHECK (first_paid_date IS NULL OR contract_date IS NOT NULL),
  FOREIGN KEY (tenant_id, planner_user_id) REFERENCES app.membership(tenant_id, user_id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id)
);
CREATE INDEX sales_contract_planner ON app.sales_contract(tenant_id, planner_user_id) WHERE deleted_at IS NULL;
ALTER TABLE app.sales_contract OWNER TO bz_owner;
CREATE TRIGGER sales_contract_bump_version BEFORE UPDATE ON app.sales_contract
  FOR EACH ROW EXECUTE FUNCTION app.row_bump_version();

ALTER TABLE app.sales_contract ENABLE ROW LEVEL SECURITY; ALTER TABLE app.sales_contract FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.sales_contract
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_scope_read ON app.sales_contract AS RESTRICTIVE FOR SELECT TO bz_app
  USING (app.owner_visible(planner_user_id));
CREATE POLICY owner_scope_ins ON app.sales_contract AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.owner_writable(planner_user_id) AND created_by_user_id = app.current_user_id()
              AND app.customer_of_planner(customer_id, planner_user_id));
CREATE POLICY owner_scope_upd ON app.sales_contract AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.owner_writable(planner_user_id))
  WITH CHECK (app.owner_writable(planner_user_id) AND app.customer_of_planner(customer_id, planner_user_id));

GRANT SELECT (id, tenant_id, planner_user_id, customer_id, status, monthly_premium, expected_date, contract_date, first_paid_date,
              paid_installments, insurer_name, product_name, created_by_user_id, version, created_at, updated_at, deleted_at)
  ON app.sales_contract TO bz_app;
GRANT INSERT (id, tenant_id, planner_user_id, customer_id, status, monthly_premium, expected_date, contract_date, first_paid_date,
              paid_installments, insurer_name, product_name, created_by_user_id) ON app.sales_contract TO bz_app;
GRANT UPDATE (customer_id, status, monthly_premium, expected_date, contract_date, first_paid_date, paid_installments,
              insurer_name, product_name, deleted_at) ON app.sales_contract TO bz_app;
