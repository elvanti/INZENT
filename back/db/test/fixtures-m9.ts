import { KA, KB, OB, PA, TA, TB } from './fixtures-m2';
import { CA1, CB1 } from './fixtures-m3';

// M9(0017) 시드: SEED_M2 위에 실행(CA1·CB1은 FK 없는 대상 id라 M3 없이도 된다). 재입력 표시 A·B 한 줄씩(격리 자동 테스트).
export const SEED_M9 = `
insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation) values
  ('${TA}', '${PA}', 'customer', '${CA1}', 'rrn_enc', '${KA}', 1),
  ('${TB}', '${OB}', 'customer', '${CB1}', 'rrn_enc', '${KB}', 1);
`;
