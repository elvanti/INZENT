-- 쿠폰 테스트 충전(2026-12-12 사용자 결정). 결제 기능이 생기기 전까지 개발·스테이징에서는 설계사가 결제 없이
-- 자기 몫을 직접 채워 고객 인증 링크를 시험한다. 결제가 붙으면 이 자리가 결제 단계가 된다.
--  · 운영(production)에서는 API 가 거절한다(BZ_ENV 판정은 DB 가 모르므로 API 몫이다). 원장 kind 'test_charge' 로
--    실제 지급('grant')과 구분해 남기고 감사도 남긴다.
--  · 받을 수 있는 사람은 지급과 같다(app.coupon_member_ok: 대표·관리자·팀장·설계사, 활성). 한 번에 1..1000장.
-- 0000–0069는 수정하지 않는다.

INSERT INTO audit.action_code (code) VALUES ('coupon_test_charge');

ALTER TABLE app.coupon_ledger DROP CONSTRAINT coupon_ledger_kind_check;
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_kind_check
  CHECK (kind IN ('grant', 'distribute_out', 'distribute_in', 'use', 'test_charge'));
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_test_charge_check
  CHECK (kind <> 'test_charge' OR (actor_user_id IS NOT NULL AND delta > 0));

CREATE FUNCTION app.coupon_test_charge(p_qty int) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid := app.current_tenant(); v_me uuid := app.current_user_id(); v_balance int;
BEGIN
  IF v_tenant IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'coupon_test_charge: tenant context required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_tenant AND t.status = 'active')
     OR NOT app.coupon_member_ok(v_tenant, v_me) THEN
    RAISE EXCEPTION 'coupon_test_charge: not a member' USING ERRCODE = 'IZC02';
  END IF;
  IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'coupon_test_charge: quantity 1..1000'; END IF;
  v_balance := app.coupon_move(app.coupon_wallet_lock(v_tenant, v_me), p_qty, 'test_charge', NULL, v_me, NULL, NULL);
  PERFORM audit.append(v_tenant, 'user', v_me, 'coupon_test_charge', 'coupon_wallet', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('quantity', p_qty));
  RETURN v_balance;
END $$;
ALTER FUNCTION app.coupon_test_charge(int) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.coupon_test_charge(int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.coupon_test_charge(int) TO bz_app;
