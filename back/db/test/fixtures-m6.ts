import { KA, KB, OB, PA, TA, TB } from './fixtures-m2';
import { CLA, CLB } from './fixtures-m5';

// M6 시드: SEED_M2~M5 위에 실행. 청구 A·B를 signed로 올리고(비대면 → commitment 확인) 대상마다 묶음 문서 1개.
const u = (n: string) => `00000000-0000-4000-8000-0000000006${n}`;
export const DFA = u('f1');
export const DFB = u('f2');
const hex32 = (b: string) => `'\\x${b.repeat(32)}'`;

export const SEED_M6 = `
update app.claim set status = 'signed' where id in ('${CLA}', '${CLB}');
insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
  ('${DFA}', '${TA}', '${PA}', 'claim_document', 'doc/a', 'application/pdf', 10, 60, '${KA}', ${hex32('a1')}),
  ('${DFB}', '${TB}', '${OB}', 'claim_document', 'doc/b', 'application/pdf', 10, 60, '${KB}', ${hex32('b1')});
insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, commitment_verified, generated_by_user_id)
  select '${TA}', id, 'fax_bundle', '${DFA}', 3, ${hex32('c1')}, true, '${PA}' from app.claim_target where claim_id = '${CLA}';
insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, commitment_verified, generated_by_user_id)
  select '${TB}', id, 'fax_bundle', '${DFB}', 3, ${hex32('c2')}, true, '${OB}' from app.claim_target where claim_id = '${CLB}';
`;
