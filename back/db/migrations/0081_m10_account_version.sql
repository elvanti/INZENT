-- 두 기기가 같은 구형 계좌를 옮길 때 나중 요청이 그사이 고친 계좌를 덮지 않게 한다.
ALTER TABLE app.customer_bank_account
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
GRANT SELECT (version) ON app.customer_bank_account TO bz_app;
CREATE TRIGGER customer_account_bump_version BEFORE UPDATE ON app.customer_bank_account
  FOR EACH ROW EXECUTE FUNCTION app.bump_version();
