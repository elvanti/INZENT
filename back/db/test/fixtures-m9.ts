import { KA, KB, OB, PA, TA, TB } from './fixtures-m2';
import { CA1, CB1 } from './fixtures-m3';

// M9(0017·0020) 시드: SEED_M2 위에 실행(CA1·CB1은 FK 없는 대상 id라 M3 없이도 된다). 재입력 표시 A·B 한 줄씩(격리 자동 테스트).
// 0018(N3)부터 재입력 표시는 잃은 세대가 shredding일 때만 들어간다. 격리 시드는 세대를 active로 둔 채 넣어야 하므로
// 이 문장만 트리거를 끄고 넣는다(슈퍼유저 시드 전용, 실제 생성 경로는 app.key_shred_batch).
export const SEED_M9 = `
set session_replication_role = replica;
insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation) values
  ('${TA}', '${PA}', 'customer', '${CA1}', 'rrn_enc', '${KA}', 1),
  ('${TB}', '${OB}', 'customer', '${CB1}', 'rrn_enc', '${KB}', 1);
-- 0020 전송 기록 A·B 한 줄씩(SEED_M5·M6 위: 대상·문서). 청구가 sending이 아닌 격리 시드라 같은 방식으로 트리거를 끄고 넣는다
insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, status, recorded_by_user_id, completed_at)
  select d.tenant_id, d.claim_target_id, d.id, 'self_manual', 'seed-req-' || d.tenant_id, 'delivered',
         case when d.tenant_id = '${TA}' then '${PA}'::uuid else '${OB}'::uuid end, now()
    from app.claim_document d where d.kind = 'fax_bundle';
reset session_replication_role;
`;
