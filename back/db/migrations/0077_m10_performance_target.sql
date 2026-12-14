-- 설계사 월 목표(2026-12-15): 내 페이지 실적의 달성률(성립 월납보험료 ÷ 목표). 한 사람·한 달에 한 행이고, 지우면 premium 을 null 로 둔다.
--  · 보기는 실적 계약(0075)과 같다(본인·owner·admin·배정 assistant). 쓰기는 본인만이다: 배정 assistant 도 대신 정하지 않는다.
-- 0000–0076 은 고치지 않는다.

CREATE TABLE app.performance_target (
  tenant_id       uuid NOT NULL REFERENCES app.tenant(id),
  planner_user_id uuid NOT NULL,
  month           date NOT NULL CHECK (extract(day FROM month) = 1),
  premium         bigint CHECK (premium BETWEEN 1 AND 1000000000),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, planner_user_id, month),
  FOREIGN KEY (tenant_id, planner_user_id) REFERENCES app.membership(tenant_id, user_id)
);
ALTER TABLE app.performance_target OWNER TO bz_owner;

ALTER TABLE app.performance_target ENABLE ROW LEVEL SECURITY; ALTER TABLE app.performance_target FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.performance_target
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_scope_read ON app.performance_target AS RESTRICTIVE FOR SELECT TO bz_app
  USING (app.owner_visible(planner_user_id));
CREATE POLICY self_ins ON app.performance_target AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (planner_user_id = app.current_user_id() AND app.current_role() <> 'assistant');
CREATE POLICY self_upd ON app.performance_target AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (planner_user_id = app.current_user_id() AND app.current_role() <> 'assistant')
  WITH CHECK (planner_user_id = app.current_user_id() AND app.current_role() <> 'assistant');

GRANT SELECT (tenant_id, planner_user_id, month, premium, updated_at) ON app.performance_target TO bz_app;
GRANT INSERT (tenant_id, planner_user_id, month, premium) ON app.performance_target TO bz_app;
GRANT UPDATE (premium, updated_at) ON app.performance_target TO bz_app;
