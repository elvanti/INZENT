import { OA, OB, PA, TA, TB } from './fixtures-m2';
import { CA1, CB1, FA, FB } from './fixtures-m3';

// M9(0020) 시드: SEED_M5·M6 위에 실행.
export const SEED_M9 = `
set session_replication_role = replica;
-- 0020 전송 기록 A·B 한 줄씩(SEED_M5·M6 위: 대상·문서). 청구가 sending이 아닌 격리 시드라 같은 방식으로 트리거를 끄고 넣는다
insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, status, recorded_by_user_id, completed_at)
  select d.tenant_id, d.claim_target_id, d.id, 'self_manual', 'seed-req-' || d.tenant_id, 'delivered',
         case when d.tenant_id = '${TA}' then '${PA}'::uuid else '${OB}'::uuid end, now()
    from app.claim_document d where d.kind = 'fax_bundle';
reset session_replication_role;
-- 0031 TOTP 초기화 일회성 코드 A·B 한 줄씩(격리 시드)
insert into app.totp_reset_ticket (tenant_id, target_user_id, issued_by_user_id, code_hash, verified_method, expires_at) values
  ('${TA}', '${PA}', '${OB}', decode(repeat('11', 32), 'hex'), 'in_person', now() + interval '30 minutes'),
  ('${TB}', '${OB}', '${PA}', decode(repeat('22', 32), 'hex'), 'phone', now() + interval '30 minutes');
-- 0048 조직 팩스 설정 A·B 한 줄씩(감싼 키 자리는 가짜 바이트)
insert into app.tenant_fax_setting (tenant_id, link_id, secret_sealed, corp_num, sender_number, updated_by_user_id) values
  ('${TA}', 'SEED_A', decode(repeat('33', 40), 'hex'), '1234567890', '0212345678', '${OA}'),
  ('${TB}', 'SEED_B', decode(repeat('44', 40), 'hex'), '1234567891', '0212345679', '${OB}');
-- 0055 쿠폰 몫·원장 A·B 한 줄씩(아래 링크 발급에 1장씩 필요하다)
insert into app.coupon_wallet (id, tenant_id, user_id, balance) values
  ('00000000-0000-4000-8000-0000000c0a01', '${TA}', '${PA}', 5), ('00000000-0000-4000-8000-0000000c0b01', '${TB}', '${OB}', 5);
insert into app.coupon_ledger (tenant_id, wallet_id, delta, kind, actor_user_id) values
  ('${TA}', '00000000-0000-4000-8000-0000000c0a01', 5, 'distribute_in', '${OA}'),
  ('${TB}', '00000000-0000-4000-8000-0000000c0b01', 5, 'distribute_in', '${OB}');
-- 0049 미청구 조회 링크·결정 묶음 A·B 한 줄씩(결정 파일은 SEED_M3 파일을 빌린다 — 슈퍼유저라 용도 정책을 거치지 않는다)
insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by) values
  ('${TA}', '${CA1}', decode(repeat('55', 32), 'hex'), now() + interval '3 days', '${PA}'),
  ('${TB}', '${CB1}', decode(repeat('66', 32), 'hex'), now() + interval '3 days', '${OB}');
insert into app.unclaimed_decision_set (tenant_id, customer_id, file_id, updated_by) values
  ('${TA}', '${CA1}', '${FA}', '${PA}'), ('${TB}', '${CB1}', '${FB}', '${OB}');
`;
