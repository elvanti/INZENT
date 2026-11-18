-- TASK-011 PoC 스키마: schema.md §3-0 헬퍼(원문 그대로) + §4 정책을 축약 테이블 2개에 적용.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE SCHEMA app;

-- 운영은 LOGIN 역할로 접속한다. PGlite는 연결이 1개(슈퍼유저)라 NOLOGIN + SET LOCAL ROLE로 흉내 낸다.
CREATE ROLE bz_app NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA app TO bz_app;

CREATE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app.current_role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.role', true), '') $$;

CREATE TABLE app.assistant_assignment (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id         uuid NOT NULL,
  assistant_user_id uuid NOT NULL,
  planner_user_id   uuid NOT NULL,
  revoked_at        timestamptz
);
ALTER TABLE app.assistant_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.assistant_assignment FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.assistant_assignment
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
-- [schema.md §4 보강 제안] 배정 쓰기는 owner/admin만. 없으면 보조가 스스로 배정해 다른 설계사 고객을 본다(리뷰 I1).
-- 읽기는 제한하지 않는다(owner_scope의 EXISTS가 이 테이블을 읽는다). 명령별로 나눠 SELECT에는 걸리지 않게 한다.
CREATE POLICY admin_write_ins ON app.assistant_assignment AS RESTRICTIVE FOR INSERT
  WITH CHECK (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_write_upd ON app.assistant_assignment AS RESTRICTIVE FOR UPDATE
  USING (app.current_role() IN ('owner','admin')) WITH CHECK (app.current_role() IN ('owner','admin'));
CREATE POLICY admin_write_del ON app.assistant_assignment AS RESTRICTIVE FOR DELETE
  USING (app.current_role() IN ('owner','admin'));
GRANT SELECT, INSERT, UPDATE, DELETE ON app.assistant_assignment TO bz_app;

CREATE TABLE app.customer (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id     uuid NOT NULL,
  owner_user_id uuid NOT NULL,
  name          text NOT NULL
);
ALTER TABLE app.customer ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.customer FORCE  ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.customer
  USING      (tenant_id = app.current_tenant())
  WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY owner_scope ON app.customer AS RESTRICTIVE
  USING (
    owner_user_id = app.current_user_id()
    OR app.current_role() IN ('owner','admin')
    OR (app.current_role() = 'assistant' AND EXISTS (
         SELECT 1 FROM app.assistant_assignment a
         WHERE a.tenant_id = customer.tenant_id AND a.assistant_user_id = app.current_user_id()
           AND a.planner_user_id = customer.owner_user_id AND a.revoked_at IS NULL)));
GRANT SELECT, INSERT, UPDATE, DELETE ON app.customer TO bz_app;
