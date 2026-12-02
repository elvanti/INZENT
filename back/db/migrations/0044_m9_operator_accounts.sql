-- 내부 작업자(운영자) 계정·활동 기록(2026-12-03, docs/form-editor-plan.md 3단계). admin-api(bz_operator) 전용.
--  · 사용자 계정(app.app_user)과 섞지 않는다: 비밀번호·TOTP·토큰 서명 키가 모두 따로다. 사용자 서비스 키가 새도 내부 도구에 못 들어오고 반대도 같다.
--    (app.platform_staff 는 사용자 계정을 가리키는 옛 설계라 쓰지 않는다.)
--  · 계정 생성·비활성화는 jobs CLI(소유자 연결)만. admin-api 는 계정을 만들거나 비활성 계정을 되살리지 못한다(트리거).
--  · 첫 설정: CLI 가 일회성 설정 토큰(해시만 저장)을 발급 → admin-api 에서 비밀번호·TOTP 등록 → active.
--  · TOTP 비밀은 admin-api 의 키(BZ_ADMIN_TOTP_KEY)로 암호화한 값만 둔다.
CREATE TABLE app.operator_account (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email citext NOT NULL UNIQUE,
  name text NOT NULL CHECK (name <> ''),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'disabled')),
  password_hash text,                       -- argon2id. 설정 전 NULL
  setup_token_hash bytea,                   -- 일회성 설정 토큰 sha256. 설정을 마치면 NULL
  setup_expires_at timestamptz,
  totp_secret_enc bytea,                    -- admin-api TOTP 키로 감싼 값. 등록 전 NULL
  totp_last_step bigint,                    -- 이미 쓴 TOTP 스텝(재사용 거부)
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'active' OR (password_hash IS NOT NULL AND totp_secret_enc IS NOT NULL AND setup_token_hash IS NULL)),
  CHECK ((setup_token_hash IS NULL) = (setup_expires_at IS NULL))
);
CREATE TABLE app.operator_event (
  id bigserial PRIMARY KEY,
  operator_id uuid REFERENCES app.operator_account(id),   -- 로그인 실패(없는 계정)는 NULL
  action text NOT NULL CHECK (action ~ '^[a-z][a-z0-9_.]*$'),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip inet,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operator_event_operator_at ON app.operator_event(operator_id, at);
ALTER TABLE app.operator_account OWNER TO bz_owner;
ALTER TABLE app.operator_event OWNER TO bz_owner;
ALTER SEQUENCE app.operator_event_id_seq OWNER TO bz_owner;
ALTER TABLE app.operator_account ENABLE ROW LEVEL SECURITY; ALTER TABLE app.operator_account FORCE ROW LEVEL SECURITY;
ALTER TABLE app.operator_event ENABLE ROW LEVEL SECURITY; ALTER TABLE app.operator_event FORCE ROW LEVEL SECURITY;
CREATE POLICY operator_self ON app.operator_account FOR ALL TO bz_operator USING (true) WITH CHECK (true);
CREATE POLICY operator_event_rw ON app.operator_event FOR ALL TO bz_operator USING (true) WITH CHECK (true);
-- jobs CLI(operator:add·disable, 마이그레이터 = bz_owner 구성원)는 FORCE RLS 에 걸리므로 소유자 정책을 따로 둔다
CREATE POLICY owner_cli ON app.operator_account FOR ALL TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY owner_cli_event ON app.operator_event FOR ALL TO bz_owner USING (true) WITH CHECK (true);

-- admin-api 가 바꿀 수 있는 것의 최종 규칙: 비활성 계정은 되살리지 못하고, TOTP 스텝은 뒤로 가지 않는다
CREATE FUNCTION app.operator_account_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF OLD.status = 'disabled' AND NEW.status <> 'disabled' AND current_user = 'bz_operator' THEN
    RAISE EXCEPTION 'operator_account %: disabled account cannot be re-enabled here', OLD.id;
  END IF;
  IF NEW.status = 'disabled' AND OLD.status <> 'disabled' AND current_user = 'bz_operator' THEN
    RAISE EXCEPTION 'operator_account %: disable through jobs CLI', OLD.id;
  END IF;
  -- 같은 TOTP 비밀이면 스텝은 늘기만 한다(비밀을 새로 등록할 때만 초기화)
  IF NEW.totp_secret_enc IS NOT DISTINCT FROM OLD.totp_secret_enc AND OLD.totp_last_step IS NOT NULL
     AND (NEW.totp_last_step IS NULL OR NEW.totp_last_step < OLD.totp_last_step) THEN
    RAISE EXCEPTION 'operator_account %: totp step must increase', OLD.id;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
ALTER FUNCTION app.operator_account_guard() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.operator_account_guard() FROM PUBLIC;
CREATE TRIGGER operator_account_guard BEFORE UPDATE ON app.operator_account
  FOR EACH ROW EXECUTE FUNCTION app.operator_account_guard();
-- 활동 기록은 덧붙이기만
CREATE TRIGGER operator_event_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON app.operator_event
  FOR EACH STATEMENT EXECUTE FUNCTION audit.deny_mutation();

GRANT SELECT (id, email, name, status, password_hash, setup_token_hash, setup_expires_at, totp_secret_enc, totp_last_step,
              created_at, updated_at) ON app.operator_account TO bz_operator;
GRANT UPDATE (status, password_hash, setup_token_hash, setup_expires_at, totp_secret_enc, totp_last_step, updated_at)
  ON app.operator_account TO bz_operator;
GRANT SELECT, INSERT ON app.operator_event TO bz_operator;
GRANT USAGE ON SEQUENCE app.operator_event_id_seq TO bz_operator;
