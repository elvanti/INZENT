import { OB, PA, TA, TB } from './fixtures-m2';

// M10(0057·0058) 시드: SEED_M2 위에 실행. 직책(tenant_officer)은 SEED_M2 의 membership 이 트리거로 채운다.
const u = (n: string) => `00000000-0000-4000-8000-0000000001${n}`;
export const TEAM_A = u('0a');
export const TEAM_B = u('0b');
export const CODE_A = 'AAAA2222';
export const CODE_B = 'BBBB3333';

export const SEED_M10 = `
insert into app.tenant_join_code (tenant_id, code) values ('${TA}', '${CODE_A}'), ('${TB}', '${CODE_B}');
insert into app.team (id, tenant_id, name) values ('${TEAM_A}', '${TA}', 'A1팀'), ('${TEAM_B}', '${TB}', 'B1팀');
insert into app.tenant_daily_stat (tenant_id, day, metric, value) values
  ('${TA}', '2026-12-01', 'customer_count', 3), ('${TB}', '2026-12-01', 'customer_count', 1);
insert into app.team_daily_stat (tenant_id, team_id, day, metric, value) values
  ('${TA}', '${TEAM_A}', '2026-12-01', 'customer_count', 2), ('${TB}', '${TEAM_B}', '2026-12-01', 'customer_count', 1);
-- 0060 미청구 중계 요청 상태 A·B 한 줄씩(SEED_M9 의 링크에 붙인다)
insert into app.unclaimed_relay (id, tenant_id, request_id, api, two_way)
  select '00000000-0000-4000-8000-0000000002a1', tenant_id, id, 'medical', false from app.unclaimed_request where tenant_id = '${TA}' limit 1;
insert into app.unclaimed_relay (id, tenant_id, request_id, api, two_way)
  select '00000000-0000-4000-8000-0000000002b1', tenant_id, id, 'medical', false from app.unclaimed_request where tenant_id = '${TB}' limit 1;
-- 0071 쿠폰 구매 주문 A·B 한 줄씩
insert into app.coupon_order (tenant_id, user_id, bundle_id, quantity, amount_krw, status, payment, paid_at) values
  ('${TA}', '${PA}', 'c10', 10, 9900, 'paid', 'test', now()), ('${TB}', '${OB}', 'c10', 10, 9900, 'paid', 'test', now());
-- 0075 상담 기록·실적 계약 A·B 한 줄씩(고객 없이)
insert into app.consultation (tenant_id, planner_user_id, customer_name, phone, stage, at, created_by_user_id) values
  ('${TA}', '${PA}', '김가망', '01012345678', 'first_meeting', '2026-12-20T14:30', '${PA}'),
  ('${TB}', '${OB}', '이가망', '01087654321', 'first_meeting', '2026-12-20T14:30', '${OB}');
insert into app.sales_contract (tenant_id, planner_user_id, status, monthly_premium, contract_date, paid_installments, created_by_user_id) values
  ('${TA}', '${PA}', 'in_force', 50000, '2026-01-10', 3, '${PA}'),
  ('${TB}', '${OB}', 'in_force', 30000, '2026-01-10', 3, '${OB}');
-- 0077 월 목표 A·B 한 줄씩
insert into app.performance_target (tenant_id, planner_user_id, month, premium) values
  ('${TA}', '${PA}', '2026-12-01', 1000000), ('${TB}', '${OB}', '2026-12-01', 500000);
-- 0079 설계사 프로필·보험사 사번 A·B 한 줄씩
insert into app.planner_profile (tenant_id, user_id, title) values ('${TA}', '${PA}', 'A 타이틀'), ('${TB}', '${OB}', 'B 타이틀');
insert into app.planner_insurer_code (tenant_id, user_id, insurer_id, code)
  select '${TA}'::uuid, '${PA}'::uuid, min(id), 'A-1' from ref.insurer having count(*) > 0
  union all select '${TB}'::uuid, '${OB}'::uuid, min(id), 'B-1' from ref.insurer having count(*) > 0;
-- 0080 알림 받을 브라우저·보낸 상담 알림 A·B 한 줄씩
insert into app.push_subscription (tenant_id, user_id, endpoint, p256dh, auth) values
  ('${TA}', '${PA}', 'https://fcm.googleapis.com/fcm/send/a', 'B${'x'.repeat(86)}', '${'a'.repeat(22)}'),
  ('${TB}', '${OB}', 'https://fcm.googleapis.com/fcm/send/b', 'B${'x'.repeat(86)}', '${'a'.repeat(22)}');
insert into app.consultation_reminder (tenant_id, consultation_id, fire_at)
  select tenant_id, id, at - interval '30 minutes' from app.consultation where tenant_id in ('${TA}', '${TB}');
`;
