-- 고객 인증 링크 쿠폰(2026-12-10 사용자 결정). 링크 1개(내보험다보여 + 심평원 조회를 함께) = 쿠폰 1장.
--  · 지급: 운영자(내부 도구, bz_operator)가 조직 공용분(지점장 몫) 또는 사람(개인 사용자·조직 구성원)에게 준다. 유효기간·결제 없음
--  · 나눠 주기: 대표·관리자(owner·admin)가 공용분에서 구성원(owner·admin·planner)에게 옮긴다.
--    가입으로 만든 테넌트는 구성원을 초대해도 kind = 'solo' 로 남으므로 kind 는 보지 않는다
--  · 사용: 고객이 조회를 끝내 제출할 때(unclaimed_submit) 링크 발급자 몫에서 1장 뺀다
--  · 발급: 내 몫 - 아직 열린(만료 전) 내 링크 수 >= 1 일 때만. 그래서 제출 때 모자라는 일이 없다
--    (몫은 사용으로만 줄고, 나눠 준 것을 거둬들이는 길은 두지 않는다)
-- 이 마이그레이션 전에 보낸 링크는 쿠폰 없이 끝난다(coupon = false).
-- 잔량 변경은 아래 DEFINER 함수만 한다. 원장(coupon_ledger)은 추가만 된다.

INSERT INTO audit.action_code (code) VALUES ('coupon_grant'), ('coupon_distribute');

CREATE TABLE app.coupon_wallet (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  user_id uuid REFERENCES app.app_user(id),          -- NULL = 조직 공용분(대표·관리자가 나눠 준다)
  balance int NOT NULL DEFAULT 0 CHECK (balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE NULLS NOT DISTINCT (tenant_id, user_id)
);

CREATE TABLE app.coupon_ledger (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  wallet_id uuid NOT NULL REFERENCES app.coupon_wallet(id),
  delta int NOT NULL CHECK (delta <> 0),
  kind text NOT NULL CHECK (kind IN ('grant', 'distribute_out', 'distribute_in', 'use')),
  operator_id uuid REFERENCES app.operator_account(id),
  actor_user_id uuid REFERENCES app.app_user(id),
  unclaimed_request_id uuid REFERENCES app.unclaimed_request(id),
  memo text CHECK (char_length(memo) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind <> 'grant' OR (operator_id IS NOT NULL AND delta > 0)),
  CHECK (kind <> 'use' OR (unclaimed_request_id IS NOT NULL AND delta = -1)),
  CHECK (kind NOT IN ('distribute_out', 'distribute_in') OR actor_user_id IS NOT NULL)
);
CREATE INDEX coupon_ledger_wallet ON app.coupon_ledger(wallet_id, id);
CREATE UNIQUE INDEX coupon_ledger_one_use ON app.coupon_ledger(unclaimed_request_id) WHERE kind = 'use';

ALTER TABLE app.coupon_wallet OWNER TO bz_owner;
ALTER TABLE app.coupon_ledger OWNER TO bz_owner;

CREATE FUNCTION app.coupon_ledger_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'coupon_ledger is append-only';
END $$;
CREATE TRIGGER coupon_ledger_append_only BEFORE UPDATE OR DELETE ON app.coupon_ledger
  FOR EACH ROW EXECUTE FUNCTION app.coupon_ledger_append_only();

-- 앞으로 보내는 링크만 쿠폰을 쓴다. 앱은 이 칸을 쓰지 못한다(기본값 true)
ALTER TABLE app.unclaimed_request ADD COLUMN coupon boolean NOT NULL DEFAULT false;
ALTER TABLE app.unclaimed_request ALTER COLUMN coupon SET DEFAULT true;
GRANT SELECT (coupon) ON app.unclaimed_request TO bz_app;

-- ───────── RLS ─────────
ALTER TABLE app.coupon_wallet ENABLE ROW LEVEL SECURITY; ALTER TABLE app.coupon_wallet FORCE ROW LEVEL SECURITY;
ALTER TABLE app.coupon_ledger ENABLE ROW LEVEL SECURITY; ALTER TABLE app.coupon_ledger FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.coupon_wallet
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.coupon_ledger
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
-- 앱: 내 몫, 대표·관리자는 그 조직의 전부. 쓰기 GRANT 는 없다(DEFINER 함수만)
CREATE POLICY own_or_admin_read ON app.coupon_wallet AS RESTRICTIVE FOR SELECT TO bz_app USING (
  user_id = app.current_user_id() OR app.current_role() IN ('owner', 'admin'));
CREATE POLICY own_or_admin_read ON app.coupon_ledger AS RESTRICTIVE FOR SELECT TO bz_app USING (
  app.current_role() IN ('owner', 'admin') OR EXISTS (
    SELECT 1 FROM app.coupon_wallet w WHERE w.id = coupon_ledger.wallet_id AND w.user_id = app.current_user_id()));
CREATE POLICY owner_all ON app.coupon_wallet TO bz_owner USING (true) WITH CHECK (true);
CREATE POLICY owner_all ON app.coupon_ledger TO bz_owner USING (true) WITH CHECK (true);
GRANT SELECT (id, tenant_id, user_id, balance, updated_at) ON app.coupon_wallet TO bz_app;
GRANT SELECT (id, tenant_id, wallet_id, delta, kind, actor_user_id, unclaimed_request_id, created_at) ON app.coupon_ledger TO bz_app;

-- ───────── 함수 ─────────
-- 몫 한 줄을 (없으면 만들고) 잠근다
CREATE FUNCTION app.coupon_wallet_lock(p_tenant uuid, p_user uuid) RETURNS app.coupon_wallet
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE w app.coupon_wallet%ROWTYPE;
BEGIN
  INSERT INTO app.coupon_wallet (tenant_id, user_id) VALUES (p_tenant, p_user) ON CONFLICT DO NOTHING;
  SELECT * INTO w FROM app.coupon_wallet x WHERE x.tenant_id = p_tenant AND x.user_id IS NOT DISTINCT FROM p_user FOR UPDATE;
  RETURN w;
END $$;

CREATE FUNCTION app.coupon_move(w app.coupon_wallet, p_delta int, p_kind text, p_operator uuid, p_actor uuid,
                                p_request uuid, p_memo text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_balance int;
BEGIN
  UPDATE app.coupon_wallet SET balance = balance + p_delta, updated_at = now() WHERE id = w.id RETURNING balance INTO v_balance;
  INSERT INTO app.coupon_ledger (tenant_id, wallet_id, delta, kind, operator_id, actor_user_id, unclaimed_request_id, memo)
  VALUES (w.tenant_id, w.id, p_delta, p_kind, p_operator, p_actor, p_request, p_memo);
  RETURN v_balance;
END $$;

-- 링크를 보낼 수 있는 구성원인가(대표·관리자·설계사, 활성)
CREATE FUNCTION app.coupon_member_ok(p_tenant uuid, p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM app.membership m JOIN app.app_user u ON u.id = m.user_id
                  WHERE m.tenant_id = p_tenant AND m.user_id = p_user AND m.status = 'active'
                    AND m.role IN ('owner', 'admin', 'planner') AND u.status = 'active')
$$;

-- 운영자 지급(실행 권한은 bz_operator 만). p_user NULL = 공용분(대표·관리자가 나눠 준다)
CREATE FUNCTION app.coupon_grant(p_operator uuid, p_tenant uuid, p_user uuid, p_qty int, p_memo text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_balance int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.operator_account o WHERE o.id = p_operator AND o.status = 'active') THEN
    RAISE EXCEPTION 'coupon_grant: operator not active';
  END IF;
  IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'coupon_grant: quantity 1..10000'; END IF;
  -- 테넌트·소속 RLS 는 컨텍스트를 본다(운영자 연결에는 없다). 끝나면 비운다
  PERFORM app.sigreq_public_ctx(p_tenant);
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = p_tenant AND t.status = 'active') THEN
    RAISE EXCEPTION 'coupon_grant: tenant not active';
  END IF;
  IF p_user IS NOT NULL AND NOT app.coupon_member_ok(p_tenant, p_user) THEN RAISE EXCEPTION 'coupon_grant: not a member'; END IF;
  v_balance := app.coupon_move(app.coupon_wallet_lock(p_tenant, p_user), p_qty, 'grant', p_operator, NULL, NULL, NULLIF(btrim(p_memo), ''));
  PERFORM audit.append(p_tenant, 'operator', p_operator, 'coupon_grant', 'coupon_wallet', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('quantity', p_qty, 'pool', p_user IS NULL, 'user_id', p_user));
  PERFORM app.sigreq_public_ctx(NULL);
  RETURN v_balance;
END $$;

-- 운영자 조회(실행 권한은 bz_operator 만): 이메일의 사람이 속한 테넌트마다 내 몫·조직 공용분
CREATE FUNCTION app.coupon_lookup(p_email text)
RETURNS TABLE (tenant_id uuid, tenant_name text, tenant_kind text, user_id uuid, user_name text, role text,
               user_balance int, pool_balance int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_user uuid;
BEGIN
  SELECT x.id INTO v_user FROM app.app_user x WHERE lower(x.email::text) = lower(btrim(p_email)) AND x.status = 'active';
  IF v_user IS NULL THEN RETURN; END IF;
  -- 그 사람 컨텍스트로 소속(self_read)·테넌트(member_read)를 읽는다. 끝나면 비운다
  PERFORM set_config('app.user_id', v_user::text, true), set_config('app.tenant_id', '', true), set_config('app.role', '', true);
  RETURN QUERY
    SELECT t.id, t.name, t.kind, u.id, u.name, m.role::text,
           COALESCE((SELECT w.balance FROM app.coupon_wallet w WHERE w.tenant_id = t.id AND w.user_id = u.id), 0),
           COALESCE((SELECT w.balance FROM app.coupon_wallet w WHERE w.tenant_id = t.id AND w.user_id IS NULL), 0)
      FROM app.app_user u JOIN app.membership m ON m.user_id = u.id AND m.status = 'active'
      JOIN app.tenant t ON t.id = m.tenant_id AND t.status = 'active'
     WHERE u.id = v_user
     ORDER BY t.name, t.id;
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

-- 대표·관리자가 공용분에서 구성원에게 나눠 준다. 잠금 순서: 공용분 → 받는 사람
CREATE FUNCTION app.coupon_distribute(p_to_user uuid, p_qty int) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid := app.current_tenant(); v_me uuid := app.current_user_id(); pool app.coupon_wallet%ROWTYPE; v_left int;
BEGIN
  IF v_tenant IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'coupon_distribute: tenant context required'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.membership m JOIN app.tenant t ON t.id = m.tenant_id AND t.status = 'active'
                  WHERE m.tenant_id = v_tenant AND m.user_id = v_me AND m.status = 'active' AND m.role IN ('owner', 'admin')) THEN
    RAISE EXCEPTION 'coupon_distribute: owner or admin only' USING ERRCODE = '42501';
  END IF;
  IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'coupon_distribute: quantity 1..10000'; END IF;
  IF NOT app.coupon_member_ok(v_tenant, p_to_user) THEN RAISE EXCEPTION 'coupon_distribute: not a member' USING ERRCODE = 'IZC02'; END IF;
  pool := app.coupon_wallet_lock(v_tenant, NULL);
  IF pool.balance < p_qty THEN RAISE EXCEPTION 'coupon_distribute: pool has % left', pool.balance USING ERRCODE = 'IZC01'; END IF;
  v_left := app.coupon_move(pool, -p_qty, 'distribute_out', NULL, v_me, NULL, NULL);
  PERFORM app.coupon_move(app.coupon_wallet_lock(v_tenant, p_to_user), p_qty, 'distribute_in', NULL, v_me, NULL, NULL);
  PERFORM audit.append(v_tenant, 'user', v_me, 'coupon_distribute', 'coupon_wallet', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('quantity', p_qty, 'to_user_id', p_to_user));
  RETURN v_left;
END $$;

-- 링크 발급: 내 몫이 아직 열린 내 링크 수(새 링크 포함)보다 적지 않아야 한다.
-- AFTER 트리거라 RLS(담당 설계사 본인) 검사가 먼저 거절한다
CREATE FUNCTION app.unclaimed_coupon_reserve() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE w app.coupon_wallet%ROWTYPE; v_open int;
BEGIN
  IF NOT NEW.coupon THEN RETURN NULL; END IF;
  w := app.coupon_wallet_lock(NEW.tenant_id, NEW.created_by);
  SELECT count(*) INTO v_open FROM app.unclaimed_request r
   WHERE r.tenant_id = NEW.tenant_id AND r.created_by = NEW.created_by AND r.coupon
     AND r.status IN ('pending', 'opened') AND r.expires_at > now() AND r.attempts < r.max_attempts;
  IF w.balance < v_open THEN
    RAISE EXCEPTION 'unclaimed link: no coupon left (balance %, open %)', w.balance, v_open USING ERRCODE = 'IZC01';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER unclaimed_coupon_reserve AFTER INSERT ON app.unclaimed_request
  FOR EACH ROW EXECUTE FUNCTION app.unclaimed_coupon_reserve();

-- 0052 본문 + 쿠폰 1장 사용(잠금 순서: 링크 → 발급자 몫)
CREATE OR REPLACE FUNCTION app.unclaimed_submit(p_token_hash bytea, p_data_key_id uuid, p_generation int, p_wraps jsonb, p_file jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE r app.unclaimed_request%ROWTYPE; w jsonb; v_file uuid := gen_random_uuid();
BEGIN
  r := app.unclaimed_lock_verified(p_token_hash);
  IF NOT app.unclaimed_consent_complete(r.customer_id) THEN RAISE EXCEPTION 'unclaimed link: consent required'; END IF;
  IF jsonb_typeof(p_wraps) <> 'array' OR jsonb_array_length(p_wraps) < 1 THEN RAISE EXCEPTION 'unclaimed link: no wraps'; END IF;
  INSERT INTO app.data_key (id, tenant_id, owner_user_id, generation, created_by) VALUES (p_data_key_id, r.tenant_id, r.created_by, p_generation, 'customer_link');
  FOR w IN SELECT * FROM jsonb_array_elements(p_wraps) LOOP
    INSERT INTO app.data_key_wrap (data_key_id, device_key_id, alg, enc, wrapped_dek)
    VALUES (p_data_key_id, (w->>'device_key_id')::uuid, w->>'alg', decode(w->>'enc', 'hex'), decode(w->>'wrapped_dek', 'hex'));
  END LOOP;
  INSERT INTO app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
  VALUES (v_file, r.tenant_id, r.created_by, 'unclaimed_input', p_file->>'storage_key', p_file->>'mime', (p_file->>'size_bytes')::bigint,
          (p_file->>'cipher_bytes')::bigint, p_data_key_id, decode(p_file->>'sha256_cipher', 'hex'));
  UPDATE app.unclaimed_request SET status = 'submitted', submitted_at = now(), input_file_id = v_file WHERE id = r.id;
  IF r.coupon THEN
    PERFORM app.coupon_move(app.coupon_wallet_lock(r.tenant_id, r.created_by), -1, 'use', NULL, NULL, r.id, NULL);
  END IF;
  PERFORM audit.append(r.tenant_id, 'customer_link', NULL, 'unclaimed_submit', 'unclaimed_request', r.id, NULL, NULL, NULL, NULL, NULL, NULL, '{}');
  PERFORM app.sigreq_public_ctx(NULL);
END $$;

REVOKE EXECUTE ON FUNCTION app.coupon_ledger_append_only(), app.coupon_wallet_lock(uuid, uuid),
  app.coupon_move(app.coupon_wallet, int, text, uuid, uuid, uuid, text), app.coupon_member_ok(uuid, uuid),
  app.coupon_grant(uuid, uuid, uuid, int, text), app.coupon_lookup(text), app.coupon_distribute(uuid, int),
  app.unclaimed_coupon_reserve() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.coupon_grant(uuid, uuid, uuid, int, text), app.coupon_lookup(text) TO bz_operator;
GRANT EXECUTE ON FUNCTION app.coupon_distribute(uuid, int) TO bz_app;

DO $$
DECLARE o record;
BEGIN
  FOR o IN SELECT p.oid::regprocedure sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname IN ('app','ref','audit') AND pg_get_userbyid(p.proowner) <> 'bz_owner' LOOP
    EXECUTE format('ALTER ROUTINE %s OWNER TO bz_owner', o.sig);
  END LOOP;
END $$;
