import { TA, TB } from './fixtures-m2';

// M8 시드: 요금제 2개, 구독·사용량·청구서 초안 A·B.
export const SEED_M8 = `
insert into ref.plan (id, name, billing_kind, monthly_price_krw) values
  ('solo_monthly', '개인 월 구독', 'monthly_subscription', 19000), ('org_solution', '조직 솔루션', 'solution_contract', null);
insert into app.subscription (tenant_id, plan_id, status, current_period_start, current_period_end) values
  ('${TA}', 'org_solution', 'active', '2026-11-01', '2026-12-01'), ('${TB}', 'solo_monthly', 'trialing', '2026-11-01', '2026-12-01');
insert into app.usage_record (tenant_id, kind, qty, period, idempotency_key) values
  ('${TA}', 'fax_page', 3, '2026-11-01', 'fax:${TA}:R-1'), ('${TB}', 'sms', 1, '2026-11-01', 'msg:seed-b');
insert into app.invoice (tenant_id, period, lines, subtotal_krw, vat_krw, total_krw) values
  ('${TA}', '2026-10-01', '[]', 0, 0, 0), ('${TB}', '2026-10-01', '[]', 19000, 1900, 20900);
`;
