import { TA, TB } from './fixtures-m2';
import { CA1, CB1, FA } from './fixtures-m3';

// M4 시드: SEED_M2·SEED_M3 위에 실행. 보험사 2곳(손해 1·생명 1), 보험내역 A·B.
export const INS_NL = 1;
export const INS_LIFE = 2;
export const PolA = '00000000-0000-4000-8000-0000000004a1';
export const PolB = '00000000-0000-4000-8000-0000000004b1';

export const SEED_M4 = `
insert into ref.insurer (id, code, name, short_name) values
  (${INS_NL}, 'nl01', '가나손해보험', '가나손보'), (${INS_LIFE}, 'lf01', '다라생명보험', '다라생명');
insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at, claim_fax_mode) values
  (${INS_NL}, 'non_life', '0212345678', 'https://example.com/a', '2026-11-01', 'fixed'), (${INS_LIFE}, 'life', null, null, null, 'unknown');
insert into app.policy (id, tenant_id, customer_id, insurer_id, line, product_name, premium_krw, certificate_file_id) values
  ('${PolA}', '${TA}', '${CA1}', ${INS_NL}, 'non_life', '실손의료비', 35000, '${FA}'),
  ('${PolB}', '${TB}', '${CB1}', ${INS_LIFE}, 'life', '종신', 120000, null);
`;
