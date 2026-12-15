-- 증권 = 실적(2026-12-15 사용자 결정): 실적은 따로 입력하지 않고, 고객 [가입내역]에서 증권을 '신규 계약'으로 넣으면 잡힌다.
--  · contract_status 에 new(신규 계약, 이 조직이 체결)를 더한다. existing(기존 보험)·planned(신규 제안)는 실적이 아니다.
--    실적은 월마다 신규 계약 건수와 월납보험료 합계뿐이다(계약일의 달, 담당 = 고객 담당 설계사).
--  · keep_status: 유지(in_force)·실효(lapsed)·해지(terminated). 납입은 추적하지 않아(본사 총무가 확인) 설계사가 바꾼다.
--    실효·해지돼도 계약한 달 실적에서 빼지 않는다(계약 당시 건수·금액).
--  · 신규 계약은 계약일·월 보험료가 있어야 한다.
--  · app.sales_contract(0075)는 화면에서 더는 쓰지 않는다. 행은 지우지 않고 남긴다.
--  · 팀 실적(2026-12-15 사용자 결정): 팀장은 팀원별, 팀원은 팀 합계를 달마다 본다(대표·관리자는 RLS로 이미 전부 본다).
--    팀장·팀원은 남의 고객 증권을 읽지 못하므로 숫자(건수·월납·실효·해지 건수)만 DEFINER 함수 app.team_performance 로 준다.
--    월 마감 없이 볼 때마다 지금 자료로 센다.
-- 0000–0077 은 고치지 않는다.

ALTER TABLE app.policy DROP CONSTRAINT policy_contract_status_check;
ALTER TABLE app.policy
  ADD CONSTRAINT policy_contract_status_check CHECK (contract_status IN ('existing', 'planned', 'new')),
  ADD COLUMN keep_status text NOT NULL DEFAULT 'in_force' CHECK (keep_status IN ('in_force', 'lapsed', 'terminated')),
  ADD CONSTRAINT policy_new_contract_check
    CHECK (contract_status <> 'new' OR (contract_date IS NOT NULL AND premium_krw IS NOT NULL));

-- 실적 조회: 기간 안 신규 계약
CREATE INDEX policy_new_contract ON app.policy(tenant_id, contract_date)
  WHERE contract_status = 'new' AND deleted_at IS NULL;

GRANT INSERT (keep_status), UPDATE (keep_status) ON app.policy TO bz_app;

-- 팀 실적: 부른 사람(팀장·플래너)의 팀원 고객 신규 계약을 달마다 센다. 고객·상품은 넘기지 않는다.
-- 팀장(그 팀 leader_user_id)이면 설계사별 행, 팀원이면 planner_user_id 가 빈 팀 합계 행. 팀이 없거나 다른 역할이면 빈 결과.
CREATE FUNCTION app.team_performance(p_from date, p_before date)
RETURNS TABLE (planner_user_id uuid, month text, contract_count int, premium_krw bigint, lost_count int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  WITH me AS (
    SELECT m.team_id, t.leader_user_id = app.current_user_id() AS lead
      FROM app.membership m JOIN app.team t ON t.id = m.team_id AND t.tenant_id = m.tenant_id
     WHERE m.tenant_id = app.current_tenant() AND m.user_id = app.current_user_id() AND m.status = 'active'
       AND app.current_role() IN ('team_lead', 'planner')
  )
  SELECT CASE WHEN me.lead THEN c.owner_user_id END, to_char(p.contract_date, 'YYYY-MM'),
         count(*)::int, sum(p.premium_krw)::bigint, (count(*) FILTER (WHERE p.keep_status <> 'in_force'))::int
    FROM me
    JOIN app.membership mm ON mm.tenant_id = app.current_tenant() AND mm.team_id = me.team_id
    JOIN app.customer c ON c.tenant_id = mm.tenant_id AND c.owner_user_id = mm.user_id AND c.deleted_at IS NULL
    JOIN app.policy p ON p.tenant_id = c.tenant_id AND p.customer_id = c.id
   WHERE p.deleted_at IS NULL AND p.contract_status = 'new' AND p.contract_date >= p_from AND p.contract_date < p_before
   GROUP BY 1, 2
$$;
ALTER FUNCTION app.team_performance(date, date) OWNER TO bz_owner;
REVOKE EXECUTE ON FUNCTION app.team_performance(date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.team_performance(date, date) TO bz_app;
