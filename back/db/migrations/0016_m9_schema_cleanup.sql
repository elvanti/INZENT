-- M9 schema cleanup (D-049 D1·D3, schema-review A3·A4·A5): 휴면 테이블·고아 객체 정리, 중복 트리거 함수 통합.
-- 운영 데이터가 없어 expand→contract 없이 바로 DROP한다. 이 객체들은 API·jobs·다른 SQL 함수가 쓰지 않는다(사용처 0 확인).
-- A3: device_enrollment(N29)·sensitive_reentry(N31)는 TASK-038·039 착수 때 결정된 모양으로 다시 만든다.
--     테이블과 함께 소속 정책·인덱스·컬럼 GRANT가 사라진다(트리거·시퀀스 없음).
DROP TABLE app.device_enrollment;
DROP TABLE app.sensitive_reentry;

-- A4: 쓰이지 않는 enum(팩스 상태는 M7에서 다시 정의한다), 읽는 DEFINER 함수가 없는 internal_read 정책
DROP TYPE app.fax_status;
DROP POLICY internal_read ON app.customer_bank_account;

-- A5: customer_bump_version·policy_bump_version(본문 동일)을 app.bump_version() 하나로 통합. 동작은 그대로(version +1, updated_at 갱신)
-- version·updated_at 컬럼이 있는 테이블의 BEFORE UPDATE 트리거에만 붙인다.
CREATE FUNCTION app.bump_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER customer_bump_version ON app.customer;
CREATE TRIGGER customer_bump_version BEFORE UPDATE ON app.customer
  FOR EACH ROW EXECUTE FUNCTION app.bump_version();
DROP TRIGGER policy_bump_version ON app.policy;
CREATE TRIGGER policy_bump_version BEFORE UPDATE ON app.policy
  FOR EACH ROW EXECUTE FUNCTION app.bump_version();
DROP FUNCTION app.customer_bump_version();
DROP FUNCTION app.policy_bump_version();

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
