import { OB, PA, TA } from './fixtures-m2';

// M9(0020) 시드: SEED_M5·M6 위에 실행.
export const SEED_M9 = `
set session_replication_role = replica;
-- 0020 전송 기록 A·B 한 줄씩(SEED_M5·M6 위: 대상·문서). 청구가 sending이 아닌 격리 시드라 같은 방식으로 트리거를 끄고 넣는다
insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, status, recorded_by_user_id, completed_at)
  select d.tenant_id, d.claim_target_id, d.id, 'self_manual', 'seed-req-' || d.tenant_id, 'delivered',
         case when d.tenant_id = '${TA}' then '${PA}'::uuid else '${OB}'::uuid end, now()
    from app.claim_document d where d.kind = 'fax_bundle';
reset session_replication_role;
`;
