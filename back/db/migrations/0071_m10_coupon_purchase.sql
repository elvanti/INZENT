-- 쿠폰 개인 구매(2026-12-12 사용자 결정). 설계사가 /billing 에서 묶음 상품을 사서 자기 몫을 채운다.
--  · 묶음(ref.coupon_bundle)은 서버가 가진 가격으로만 판다(브라우저가 보낸 금액은 믿지 않는다). 가격은 정해지기 전 예시 값이다.
--  · 결제대행은 나중에 토스페이먼츠로 붙인다. 그때까지는 개발·스테이징에서만 결제 없이 통과시킨다(payment = 'test').
--    운영(production)은 API 가 거절한다(BZ_ENV 판정은 API 몫, 0070 과 같다). 토스를 붙일 때 결제 대기 상태·결제 키 칸을 더한다.
--  · 주문(app.coupon_order)과 원장(kind 'purchase', order_id)을 같은 트랜잭션에서 남긴다. 쓰기는 DEFINER 함수만.
-- 0000–0070은 수정하지 않는다.

INSERT INTO audit.action_code (code) VALUES ('coupon_purchase');

CREATE TABLE ref.coupon_bundle (
  id        text PRIMARY KEY CHECK (id ~ '^[a-z0-9_]{1,20}$'),
  name      text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  quantity  int NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  price_krw int NOT NULL CHECK (price_krw >= 0),   -- 부가세 포함 판매가
  sort      int NOT NULL DEFAULT 0,
  active    boolean NOT NULL DEFAULT true
);
ALTER TABLE ref.coupon_bundle OWNER TO bz_owner;
GRANT SELECT ON ref.coupon_bundle TO bz_app, bz_jobs, bz_operator;
-- 예시 가격(정해지면 새 마이그레이션으로 바꾼다)
INSERT INTO ref.coupon_bundle (id, name, quantity, price_krw, sort) VALUES
  ('c10', '쿠폰 10장', 10, 9900, 1), ('c30', '쿠폰 30장', 30, 27000, 2), ('c100', '쿠폰 100장', 100, 79000, 3);

CREATE TABLE app.coupon_order (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES app.tenant(id),
  user_id    uuid NOT NULL REFERENCES app.app_user(id),
  bundle_id  text NOT NULL REFERENCES ref.coupon_bundle(id),
  quantity   int NOT NULL CHECK (quantity > 0),
  amount_krw int NOT NULL CHECK (amount_krw >= 0),
  status     text NOT NULL CHECK (status IN ('paid')),
  payment    text NOT NULL CHECK (payment IN ('test')),
  created_at timestamptz NOT NULL DEFAULT now(),
  paid_at    timestamptz
);
CREATE INDEX coupon_order_user ON app.coupon_order(tenant_id, user_id, created_at DESC);
ALTER TABLE app.coupon_order OWNER TO bz_owner;
ALTER TABLE app.coupon_order ENABLE ROW LEVEL SECURITY; ALTER TABLE app.coupon_order FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.coupon_order
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
-- 앱은 내 주문만 읽는다. 쓰기 GRANT 는 없다(DEFINER 함수만)
CREATE POLICY own_read ON app.coupon_order AS RESTRICTIVE FOR SELECT TO bz_app USING (user_id = app.current_user_id());
CREATE POLICY owner_all ON app.coupon_order TO bz_owner USING (true) WITH CHECK (true);
GRANT SELECT (id, tenant_id, user_id, bundle_id, quantity, amount_krw, status, payment, created_at, paid_at)
  ON app.coupon_order TO bz_app;

ALTER TABLE app.coupon_ledger ADD COLUMN order_id uuid REFERENCES app.coupon_order(id);
ALTER TABLE app.coupon_ledger DROP CONSTRAINT coupon_ledger_kind_check;
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_kind_check
  CHECK (kind IN ('grant', 'distribute_out', 'distribute_in', 'use', 'test_charge', 'purchase'));
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_purchase_check
  CHECK ((kind = 'purchase') = (order_id IS NOT NULL) AND (kind <> 'purchase' OR (actor_user_id IS NOT NULL AND delta > 0)));
CREATE UNIQUE INDEX coupon_ledger_one_purchase ON app.coupon_ledger(order_id) WHERE kind = 'purchase';
GRANT SELECT (order_id) ON app.coupon_ledger TO bz_app;

-- 시험 결제(개발·스테이징): 묶음을 사서 바로 내 몫에 넣는다. 잠금 순서: 몫(주문은 새 행)
CREATE FUNCTION app.coupon_test_purchase(p_bundle text) RETURNS TABLE (order_id uuid, balance int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid := app.current_tenant(); v_me uuid := app.current_user_id(); b ref.coupon_bundle%ROWTYPE;
        w app.coupon_wallet%ROWTYPE; v_order uuid; v_balance int;
BEGIN
  IF v_tenant IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'coupon_test_purchase: tenant context required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = v_tenant AND t.status = 'active')
     OR NOT app.coupon_member_ok(v_tenant, v_me) THEN
    RAISE EXCEPTION 'coupon_test_purchase: not a member' USING ERRCODE = 'IZC02';
  END IF;
  SELECT * INTO b FROM ref.coupon_bundle x WHERE x.id = p_bundle AND x.active;
  IF NOT FOUND THEN RAISE EXCEPTION 'coupon_test_purchase: no such bundle' USING ERRCODE = 'IZC03'; END IF;
  w := app.coupon_wallet_lock(v_tenant, v_me);
  INSERT INTO app.coupon_order (tenant_id, user_id, bundle_id, quantity, amount_krw, status, payment, paid_at)
  VALUES (v_tenant, v_me, b.id, b.quantity, b.price_krw, 'paid', 'test', now()) RETURNING id INTO v_order;
  UPDATE app.coupon_wallet SET balance = coupon_wallet.balance + b.quantity, updated_at = now() WHERE id = w.id
    RETURNING coupon_wallet.balance INTO v_balance;
  INSERT INTO app.coupon_ledger (tenant_id, wallet_id, delta, kind, actor_user_id, order_id)
  VALUES (v_tenant, w.id, b.quantity, 'purchase', v_me, v_order);
  PERFORM audit.append(v_tenant, 'user', v_me, 'coupon_purchase', 'coupon_order', v_order, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('bundle', b.id, 'quantity', b.quantity, 'amount_krw', b.price_krw, 'payment', 'test'));
  RETURN QUERY SELECT v_order, v_balance;
END $$;
ALTER FUNCTION app.coupon_test_purchase(text) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.coupon_test_purchase(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.coupon_test_purchase(text) TO bz_app;
