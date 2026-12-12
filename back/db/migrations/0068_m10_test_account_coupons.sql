-- 지금까지 만든 계정은 모두 테스트 계정이라 쿠폰을 사실상 무제한(사람마다 10만 장)으로 넣는다(2026-12-12 사용자 결정, 일회성).
--  · 받는 사람: 활성 테넌트의 활성 구성원 중 쿠폰을 가질 수 있는 역할(대표·관리자·팀장·설계사, app.coupon_member_ok).
--  · 운영자 지급(app.coupon_grant)으로 넣는다: 원장(coupon_ledger)·감사 기록이 그대로 남는다. 한 번에 1만 장까지라 10번 부른다.
--    지급자는 가장 먼저 만든 활성 운영자 계정이다. 운영자 계정이 없으면 아무것도 하지 않는다(내부 도구에서 넣는다).
--  · 이 마이그레이션 뒤에 만드는 계정에는 넣지 않는다.
-- 마이그레이터는 RLS 를 우회하지 못하므로 구성원을 읽는 동안 membership 의 FORCE 를 잠시 푼다(0040 참고).
-- 0000–0067은 수정하지 않는다.

ALTER TABLE app.membership NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
  v_op uuid;
  r record;
BEGIN
  SELECT o.id INTO v_op FROM app.operator_account o WHERE o.status = 'active' ORDER BY o.created_at, o.id LIMIT 1;
  IF v_op IS NULL THEN
    RAISE NOTICE '0068: 활성 운영자 계정이 없어 테스트 계정 쿠폰을 넣지 않았다';
    RETURN;
  END IF;
  FOR r IN
    SELECT m.tenant_id, m.user_id FROM app.membership m
     WHERE m.status = 'active' AND m.role IN ('owner', 'admin', 'team_lead', 'planner')
     ORDER BY m.tenant_id, m.user_id
  LOOP
    BEGIN
      FOR i IN 1..10 LOOP
        PERFORM app.coupon_grant(v_op, r.tenant_id, r.user_id, 10000, '테스트 계정 무제한(2026-12-12)');
      END LOOP;
    EXCEPTION WHEN raise_exception THEN
      -- 테넌트가 활성이 아니거나 사용자가 정지된 경우: 그 사람만 건너뛴다(그 사람의 지급은 모두 되돌린다)
      RAISE NOTICE '0068: 건너뜀 tenant=% user=% (%)', r.tenant_id, r.user_id, SQLERRM;
    END;
  END LOOP;
END $$;
ALTER TABLE app.membership FORCE ROW LEVEL SECURITY;
