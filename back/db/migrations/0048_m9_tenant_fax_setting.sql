-- 조직별 팝빌 팩스 설정(2026-12-04 결정: 조직마다 자기 팝빌 키, 그 조직 구성원은 모두 그 키로 보낸다. 요금도 그 조직 팝빌 계정).
--  · 비밀 키는 서버 키(BZ_FAX_CRED_KEY, KeyProvider 용도 fax_credential)로 감싼 값만 둔다. 평문 키는 DB 에 없다.
--  · 읽기: 구성원 모두(API 가 보낼 때 쓴다 — 응답에는 비밀 키를 싣지 않는다), bz_jobs(결과 확인).
--  · 쓰기: owner·admin(tenant.settings). 바꾼 사람은 자기 자신으로만 남긴다.
CREATE TABLE app.tenant_fax_setting (
  tenant_id uuid PRIMARY KEY REFERENCES app.tenant(id),
  link_id text NOT NULL CHECK (link_id ~ '^[A-Za-z0-9_.-]{1,40}$'),
  secret_sealed bytea NOT NULL CHECK (octet_length(secret_sealed) BETWEEN 30 AND 1024),
  corp_num text NOT NULL CHECK (corp_num ~ '^[0-9]{10}$'),
  sender_number text NOT NULL CHECK (sender_number ~ '^[0-9]{8,12}$'),
  test_mode boolean NOT NULL DEFAULT false,
  updated_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE app.tenant_fax_setting OWNER TO bz_owner;
CREATE TRIGGER tenant_fax_setting_touch BEFORE UPDATE ON app.tenant_fax_setting
  FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

ALTER TABLE app.tenant_fax_setting ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.tenant_fax_setting FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.tenant_fax_setting
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY admin_write_ins ON app.tenant_fax_setting AS RESTRICTIVE FOR INSERT TO bz_app
  WITH CHECK (app.current_role() IN ('owner','admin') AND updated_by_user_id = app.current_user_id());
CREATE POLICY admin_write_upd ON app.tenant_fax_setting AS RESTRICTIVE FOR UPDATE TO bz_app
  USING (app.current_role() IN ('owner','admin'))
  WITH CHECK (app.current_role() IN ('owner','admin') AND updated_by_user_id = app.current_user_id());
CREATE POLICY admin_write_del ON app.tenant_fax_setting AS RESTRICTIVE FOR DELETE TO bz_app
  USING (app.current_role() IN ('owner','admin'));

GRANT SELECT, INSERT, DELETE ON app.tenant_fax_setting TO bz_app;
GRANT UPDATE (link_id, secret_sealed, corp_num, sender_number, test_mode, updated_by_user_id)
  ON app.tenant_fax_setting TO bz_app;
GRANT SELECT ON app.tenant_fax_setting TO bz_jobs;

INSERT INTO audit.action_code (code, description) VALUES ('fax_setting', '조직 팩스(팝빌) 설정 저장·삭제');
