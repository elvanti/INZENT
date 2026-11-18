import { OB, PA, TA, TB } from './fixtures-m2';
import { CA1, CB1, FA, FB } from './fixtures-m3';
import { INS_LIFE, INS_NL } from './fixtures-m4';

// M5 시드: SEED_M2~M4 위에 실행. 게시 템플릿(손해·생명), 청구 A·B와 자식 행, 상태 이력(A·B) 한 줄씩.
const u = (n: string) => `00000000-0000-4000-8000-0000000005${n}`;
export const TPL_NL = u('01');
export const TPL_LIFE = u('02');
export const TPL_DRAFT = u('03');
export const LAYOUT_NL = u('04');
export const CLA = u('a1');
export const CLB = u('b1');

const hex32 = (b: string) => `'\\x${b.repeat(32)}'`;

export const SEED_M5 = `
insert into ref.claim_template (id, line, version, status, schema, published_at) values
  ('${TPL_NL}', 'non_life', 1, 'published', '{"fields":[]}', now()),
  ('${TPL_LIFE}', 'life', 1, 'published', '{"fields":[]}', now()),
  ('${TPL_DRAFT}', 'non_life', 2, 'draft', '{"fields":[]}', null);
insert into ref.claim_form_layout (id, template_id, insurer_id, version, field_map, status) values
  ('${LAYOUT_NL}', '${TPL_NL}', ${INS_NL}, 1, '[]', 'published');
insert into app.claim (id, tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_customer_id, insured_name) values
  ('${CLA}', '${TA}', '${PA}', '${PA}', 'non_life', '${TPL_NL}', 'untact', '${CA1}', '김고객'),
  ('${CLB}', '${TB}', '${OB}', '${OB}', 'life', '${TPL_LIFE}', 'untact', '${CB1}', '비고객');
insert into app.claim_party (tenant_id, claim_id, role, customer_id, name) values
  ('${TA}', '${CLA}', 'insured', '${CA1}', '김고객'), ('${TB}', '${CLB}', 'insured', '${CB1}', '비고객');
insert into app.claim_target (tenant_id, claim_id, seq, insurer_id, form_layout_id) values
  ('${TA}', '${CLA}', 1, ${INS_NL}, '${LAYOUT_NL}'), ('${TB}', '${CLB}', 1, ${INS_LIFE}, null);
insert into app.claim_attachment (tenant_id, claim_id, file_id, page_order, uploaded_by) values
  ('${TA}', '${CLA}', '${FA}', 1, 'planner'), ('${TB}', '${CLB}', '${FB}', 1, 'planner');
insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at) values
  ('${TA}', '${CLA}', 'claimant', '김고객', 'in_person', '${FA}', ${hex32('11')}, now()),
  ('${TB}', '${CLB}', 'claimant', '비고객', 'in_person', '${FB}', ${hex32('22')}, now());
insert into app.signature_request (tenant_id, claim_id, token_hash, roles, expires_at, created_by) values
  ('${TA}', '${CLA}', ${hex32('aa')}, '{insured}', now() + interval '72 hours', '${PA}'),
  ('${TB}', '${CLB}', ${hex32('bb')}, '{insured}', now() + interval '72 hours', '${OB}');
update app.claim set status = 'awaiting_signature' where id in ('${CLA}', '${CLB}');
`;
