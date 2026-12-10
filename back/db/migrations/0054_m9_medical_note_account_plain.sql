-- 진료 메모·고객 계좌번호를 평문으로 저장한다(2026-12-10 사용자 결정). 주민번호(rrn_enc)는 그대로 기기 키 암호문이다.
-- 옛 암호문(medical_note_enc, account_enc)은 지우지 않는다: 키가 있는 기기가 고객 화면을 열면 브라우저가 풀어 평문 칸에 다시 쓰고
-- 같은 UPDATE 로 암호문을 비운다(API). 열어 보지 않은 값은 옛 암호문으로 남는다. 0000–0053 은 고치지 않는다.

-- ───────── 진료 메모 ─────────
ALTER TABLE app.customer ADD COLUMN medical_note text CHECK (char_length(medical_note) BETWEEN 1 AND 4000);
GRANT SELECT (medical_note), INSERT (medical_note), UPDATE (medical_note) ON app.customer TO bz_app;

-- ───────── 고객 계좌 ─────────
-- 평문 계좌번호·예금주. 옛 행은 account_enc 만, 새 행·옮긴 행은 평문만 갖는다(둘 다 없거나 둘 다 있는 행은 막는다)
ALTER TABLE app.customer_bank_account
  ALTER COLUMN account_enc DROP NOT NULL,
  ADD COLUMN account_number text CHECK (account_number ~ '^[0-9-]{1,30}$' AND account_number ~ '[0-9]'),
  ADD COLUMN holder_name text CHECK (char_length(holder_name) BETWEEN 1 AND 30),
  ADD CONSTRAINT bank_account_one_form CHECK ((account_enc IS NULL) = (account_number IS NOT NULL)),
  ADD CONSTRAINT bank_account_holder_with_number CHECK (holder_name IS NULL OR account_number IS NOT NULL),
  ADD COLUMN account_encrypted boolean GENERATED ALWAYS AS (account_enc IS NOT NULL) STORED;
GRANT SELECT (account_number, holder_name, account_encrypted), INSERT (account_number, holder_name),
      UPDATE (account_number, holder_name) ON app.customer_bank_account TO bz_app;

-- 암호문을 비우는 UPDATE 도 DEK 소유 검사에 걸렸다(enc_dek_id(NULL) 은 어느 키와도 맞지 않는다). 암호문이 있을 때만 본다
CREATE OR REPLACE FUNCTION app.bank_account_enc_owner() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_owner uuid;
BEGIN
  IF NEW.account_enc IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT c.owner_user_id INTO v_owner FROM app.customer c WHERE c.id = NEW.customer_id AND c.tenant_id = NEW.tenant_id;
  IF v_owner IS NULL THEN
    RAISE EXCEPTION 'customer_bank_account: customer % not found in tenant', NEW.customer_id;
  END IF;
  PERFORM app.assert_dek_owner(app.enc_dek_id(NEW.account_enc), NEW.tenant_id, v_owner, 'customer_bank_account.account_enc');
  RETURN NEW;
END $$;
ALTER FUNCTION app.bank_account_enc_owner() OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.bank_account_enc_owner() FROM PUBLIC;

-- 계좌 저장 플래그(customer_account_storage)는 평문 계좌번호를 쓸 때도 본다
DROP TRIGGER customer_account_guard ON app.customer_bank_account;
CREATE TRIGGER customer_account_guard BEFORE INSERT OR UPDATE OF account_enc, account_number, holder_name
  ON app.customer_bank_account FOR EACH ROW EXECUTE FUNCTION app.guard_customer_account();
