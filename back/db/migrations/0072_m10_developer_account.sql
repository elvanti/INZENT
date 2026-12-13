-- 개발자 계정과 실제 설계사 같은 나머지 계정(2026-12-13 사용자 결정, 스테이징 정리).
--  ① 개발자 표시(app.app_user.developer): fillingone@naver.com 하나. 앱(bz_app)은 읽기만 하고 바꾸지 못한다(칼럼 GRANT 없음).
--     개발자만 개발·스테이징에서 다른 계정에 쿠폰을 보내고(coupon_dev_lookup·coupon_dev_grant) 테스트 충전을 한다.
--     운영(production)에서는 API 가 두 기능을 막는다(BZ_ENV 판정은 API 몫, 0070 과 같다).
--  ② 나머지 계정은 실제 설계사처럼(일회성 데이터 정리. 개발자의 소속은 건드리지 않는다):
--     · 관리자·팀장 → 설계사. 대표가 여럿인 조직은 한 명만 대표로 남긴다(개발자가 대표면 개발자, 아니면 먼저 들어온 사람).
--       조직마다 활성 대표 최소 1명 규칙(0057)이 있어 대표를 모두 내리지는 않는다. 혼자 쓰는 계정의 대표는 그대로다.
--     · 쿠폰 → 0장. 다만 아직 열린 링크에 잡힌 몫은 남긴다(고객이 제출할 때 1장 빠지므로 0으로 만들면 제출이 막힌다).
--       조직 공용분도 0(개발자가 대표·관리자인 조직은 그대로). 원장에 kind 'reset' 으로 남긴다.
-- 마이그레이터는 RLS 를 우회하지 못하므로 정리하는 동안 해당 테이블의 FORCE 를 잠시 푼다(0040·0069 참고).
-- 구성원 역할 검사(0057 membership_guard)는 current_user = bz_owner 만 건너뛰므로 정리하는 동안 bz_owner 로 바꾼다
-- (마이그레이터 LOGIN 역할은 bz_owner 구성원이다).
-- 0000–0071은 수정하지 않는다.

INSERT INTO audit.action_code (code) VALUES ('coupon_dev_grant');

ALTER TABLE app.app_user ADD COLUMN developer boolean NOT NULL DEFAULT false;

ALTER TABLE app.coupon_ledger DROP CONSTRAINT coupon_ledger_kind_check;
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_kind_check
  CHECK (kind IN ('grant', 'distribute_out', 'distribute_in', 'use', 'test_charge', 'purchase', 'dev_grant', 'reset'));
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_dev_grant_check
  CHECK (kind <> 'dev_grant' OR (actor_user_id IS NOT NULL AND delta > 0));
ALTER TABLE app.coupon_ledger ADD CONSTRAINT coupon_ledger_reset_check
  CHECK (kind <> 'reset' OR (delta < 0 AND memo IS NOT NULL));

-- ───────── 함수 ─────────
-- 지금 사용자(app.user_id)가 활성 개발자인가
CREATE FUNCTION app.is_developer() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT COALESCE((SELECT u.developer FROM app.app_user u
                    WHERE u.id = app.current_user_id() AND u.status = 'active'), false)
$$;

-- 개발자 조회: 이메일의 사람이 속한 테넌트마다 그 사람 몫(0055 coupon_lookup 과 같고, 끝나면 부른 사람 컨텍스트로 되돌린다)
CREATE FUNCTION app.coupon_dev_lookup(p_email text)
RETURNS TABLE (tenant_id uuid, tenant_name text, tenant_kind text, user_id uuid, user_name text, role text, user_balance int)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_user uuid;
  v_t text := current_setting('app.tenant_id', true);
  v_u text := current_setting('app.user_id', true);
  v_r text := current_setting('app.role', true);
BEGIN
  IF NOT app.is_developer() THEN RAISE EXCEPTION 'coupon_dev_lookup: developer only' USING ERRCODE = '42501'; END IF;
  SELECT x.id INTO v_user FROM app.app_user x WHERE lower(x.email::text) = lower(btrim(p_email)) AND x.status = 'active';
  IF v_user IS NOT NULL THEN
    -- 그 사람 컨텍스트로 소속(self_read)·테넌트(member_read)를 읽는다
    PERFORM set_config('app.user_id', v_user::text, true), set_config('app.tenant_id', '', true), set_config('app.role', '', true);
    RETURN QUERY
      SELECT t.id, t.name, t.kind, u.id, u.name, m.role::text,
             COALESCE((SELECT w.balance FROM app.coupon_wallet w WHERE w.tenant_id = t.id AND w.user_id = u.id), 0)
        FROM app.app_user u JOIN app.membership m ON m.user_id = u.id AND m.status = 'active'
        JOIN app.tenant t ON t.id = m.tenant_id AND t.status = 'active'
       WHERE u.id = v_user AND m.role IN ('owner', 'admin', 'team_lead', 'planner')
       ORDER BY t.name, t.id;
  END IF;
  PERFORM set_config('app.tenant_id', COALESCE(v_t, ''), true), set_config('app.user_id', COALESCE(v_u, ''), true),
          set_config('app.role', COALESCE(v_r, ''), true);
END $$;

-- 개발자 지급: 다른 테넌트의 사람 몫에 넣는다(원장 kind 'dev_grant', 감사는 받는 테넌트에). 끝나면 컨텍스트를 되돌린다
CREATE FUNCTION app.coupon_dev_grant(p_tenant uuid, p_user uuid, p_qty int, p_memo text) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  v_me uuid := app.current_user_id();
  v_t text := current_setting('app.tenant_id', true);
  v_r text := current_setting('app.role', true);
  v_balance int;
BEGIN
  IF NOT app.is_developer() THEN RAISE EXCEPTION 'coupon_dev_grant: developer only' USING ERRCODE = '42501'; END IF;
  IF p_qty IS NULL OR p_qty NOT BETWEEN 1 AND 10000 THEN RAISE EXCEPTION 'coupon_dev_grant: quantity 1..10000'; END IF;
  -- 받는 테넌트의 소속 RLS 는 그 테넌트 컨텍스트로 본다
  PERFORM app.sigreq_public_ctx(p_tenant);
  IF NOT EXISTS (SELECT 1 FROM app.tenant t WHERE t.id = p_tenant AND t.status = 'active')
     OR p_user IS NULL OR NOT app.coupon_member_ok(p_tenant, p_user) THEN
    RAISE EXCEPTION 'coupon_dev_grant: not a member' USING ERRCODE = 'IZC02';
  END IF;
  v_balance := app.coupon_move(app.coupon_wallet_lock(p_tenant, p_user), p_qty, 'dev_grant', NULL, v_me, NULL,
                               NULLIF(btrim(p_memo), ''));
  PERFORM set_config('app.user_id', v_me::text, true);
  PERFORM audit.append(p_tenant, 'user', v_me, 'coupon_dev_grant', 'coupon_wallet', NULL, NULL, NULL, NULL, NULL, NULL, NULL,
                       jsonb_build_object('quantity', p_qty, 'user_id', p_user));
  PERFORM set_config('app.tenant_id', COALESCE(v_t, ''), true), set_config('app.role', COALESCE(v_r, ''), true);
  RETURN v_balance;
END $$;

-- 테스트 충전(0070)은 개발자만
CREATE OR REPLACE FUNCTION app.coupon_test_charge(p_qty int) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE v_tenant uuid := app.current_tenant(); v_me uuid := app.current_user_id(); v_balance int;
BEGIN
  IF v_tenant IS NULL OR v_me IS NULL THEN RAISE EXCEPTION 'coupon_test_charge: tenant context required'; END IF;
  IF NOT app.is_developer() THEN RAISE EXCEPTION 'coupon_test_charge: developer only' USING ERRCODE = '42501'; END IF;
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

ALTER FUNCTION app.is_developer() OWNER TO bz_owner;
ALTER FUNCTION app.coupon_dev_lookup(text) OWNER TO bz_owner;
ALTER FUNCTION app.coupon_dev_grant(uuid, uuid, int, text) OWNER TO bz_owner;
ALTER FUNCTION app.coupon_test_charge(int) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.is_developer(), app.coupon_dev_lookup(text), app.coupon_dev_grant(uuid, uuid, int, text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.is_developer(), app.coupon_dev_lookup(text), app.coupon_dev_grant(uuid, uuid, int, text)
  TO bz_app;

-- ───────── ① 개발자 ─────────
UPDATE app.app_user SET developer = true WHERE lower(email::text) = 'fillingone@naver.com';

-- ───────── ② 나머지 계정 정리 ─────────
SET LOCAL ROLE bz_owner;
ALTER TABLE app.membership NO FORCE ROW LEVEL SECURITY;
ALTER TABLE app.team NO FORCE ROW LEVEL SECURITY;
ALTER TABLE app.unclaimed_request NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
  v_dev uuid;
  r record;
  v_keep int;
BEGIN
  SELECT u.id INTO v_dev FROM app.app_user u WHERE u.developer;
  IF v_dev IS NULL THEN RAISE NOTICE '0072: 개발자 계정(fillingone@naver.com)이 없다'; END IF;

  -- 팀장은 팀을 놓고 설계사로
  UPDATE app.team t SET leader_user_id = NULL
   WHERE t.leader_user_id IS NOT NULL AND t.leader_user_id IS DISTINCT FROM v_dev;
  UPDATE app.membership m SET role = 'planner'
   WHERE m.role IN ('admin', 'team_lead') AND m.user_id IS DISTINCT FROM v_dev;
  -- 대표가 여럿인 조직: 개발자(대표일 때) 또는 먼저 들어온 한 명만 남긴다
  UPDATE app.membership m SET role = 'planner'
    FROM (SELECT x.id, row_number() OVER (PARTITION BY x.tenant_id
                                          ORDER BY (x.user_id = v_dev) DESC NULLS LAST,
                                                   COALESCE(x.joined_at, x.created_at), x.id) AS n
            FROM app.membership x WHERE x.role = 'owner' AND x.status = 'active') o
   WHERE m.id = o.id AND o.n > 1 AND m.user_id IS DISTINCT FROM v_dev;

  -- 쿠폰: 열린 링크에 잡힌 몫만 남기고 0으로
  FOR r IN
    SELECT w.id, w.tenant_id, w.user_id, w.balance,
           CASE WHEN w.user_id IS NULL THEN 0 ELSE (
             SELECT count(*)::int FROM app.unclaimed_request q
              WHERE q.tenant_id = w.tenant_id AND q.created_by = w.user_id AND q.coupon
                AND q.status IN ('pending', 'opened') AND q.expires_at > now() AND q.attempts < q.max_attempts) END AS keep
      FROM app.coupon_wallet w
     WHERE w.balance > 0
       AND (v_dev IS NULL OR w.user_id IS DISTINCT FROM v_dev)
       AND NOT (w.user_id IS NULL AND v_dev IS NOT NULL AND EXISTS (
             SELECT 1 FROM app.membership m WHERE m.tenant_id = w.tenant_id AND m.user_id = v_dev
                AND m.status = 'active' AND m.role IN ('owner', 'admin')))
     ORDER BY w.tenant_id, w.id
  LOOP
    v_keep := LEAST(r.keep, r.balance);
    IF r.balance > v_keep THEN
      PERFORM app.coupon_move(app.coupon_wallet_lock(r.tenant_id, r.user_id), v_keep - r.balance, 'reset', NULL, NULL, NULL,
                              '실제 설계사 계정으로 정리(2026-12-13)');
    END IF;
  END LOOP;
END $$;
-- 대표 최소 1명 검사(0057, 커밋 때 도는 제약 트리거)를 여기서 돌린다. 걸린 트리거가 있으면 FORCE 를 되돌리지 못한다
SET CONSTRAINTS ALL IMMEDIATE;
ALTER TABLE app.unclaimed_request FORCE ROW LEVEL SECURITY;
ALTER TABLE app.team FORCE ROW LEVEL SECURITY;
ALTER TABLE app.membership FORCE ROW LEVEL SECURITY;
RESET ROLE;
