import { KA, KB, OA, OB, PA, TA, TB } from './fixtures-m2';

// M3 시드: SEED_M2 위에 실행한다. 모든 tenant_id 테이블에 A·B 행이 있어야 한다(격리 자동 테스트).
// 고객: CA1·CA2(TA, PA 소유), CAO(TA, OA 소유), CB1(TB, OB 소유). 파일: FA(TA, PA, KA), FB(TB, OB, KB).
const u = (n: string) => `00000000-0000-4000-8000-0000000003${n}`;
export const CA1 = u('a1');
export const CA2 = u('a2');
export const CAO = u('a3');
export const CB1 = u('b1');
export const FA = u('f1');
export const FB = u('f2');
export const DOC = u('d1');

/** crypto-core 봉투 v1 모양의 가짜 암호문(enc_blob 도메인 통과): 'BZ' + 3바이트 + dek_id(16) + 28바이트. */
export const encHex = (dekId: string) => `425a010101${dekId.replace(/-/g, '')}${'00'.repeat(28)}`;
export const encBlob = (dekId: string) => Uint8Array.from(encHex(dekId).match(/../g)!.map((b) => parseInt(b, 16)));

const enc = (dek: string) => `'\\x${encHex(dek)}'`;
const sha = (b: string) => `'\\x${b.repeat(32)}'`;

export const SEED_M3 = `
insert into app.tenant_feature_flag (tenant_id, key, enabled) values
  ('${TA}', 'customer_account_storage', true), ('${TB}', 'customer_account_storage', true);
insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, phone, created_via, medical_note_enc) values
  ('${CA1}', '${TA}', '${PA}', '${PA}', '김고객', '01012345678', 'manual', ${enc(KA)}),
  ('${CA2}', '${TA}', '${PA}', '${PA}', '김가족', null, 'manual', null),
  ('${CAO}', '${TA}', '${OA}', '${OA}', '오너고객', null, 'manual', null),
  ('${CB1}', '${TB}', '${OB}', '${OB}', '비고객', null, 'manual', ${enc(KB)});
insert into app.customer_relation (tenant_id, customer_id, related_customer_id, relation_code) values
  ('${TA}', '${CA1}', '${CA2}', 'spouse');
insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, name, created_via) values
  ('${u('b2')}', '${TB}', '${OB}', '${OB}', '비가족', 'manual');
insert into app.customer_relation (tenant_id, customer_id, related_customer_id, relation_code) values
  ('${TB}', '${CB1}', '${u('b2')}', 'child');
insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_enc) values
  ('${TA}', '${CA1}', '004', ${enc(KA)}), ('${TB}', '${CB1}', '088', ${enc(KB)});
insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
  ('${FA}', '${TA}', '${PA}', 'consent_evidence', 'k/a', 'application/pdf', 10, 60, '${KA}', ${sha('aa')}),
  ('${FB}', '${TB}', '${OB}', 'excel_import', 'k/b', 'application/vnd.ms-excel', 10, 60, '${KB}', ${sha('bb')});
insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, effective_at) values
  ('${DOC}', 'collect_use', '2026-01', ${sha('cc')}, 'consent/collect_use/2026-01', '2026-01-01');
insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, evidence_file_id, collected_by_user_id, granted_at) values
  ('${TA}', '${CA1}', '${DOC}', true, 'in_person_signature', '${FA}', '${PA}', now()),
  ('${TB}', '${CB1}', '${DOC}', true, 'untact_link', null, '${OB}', now());
insert into app.excel_import_job (tenant_id, user_id, file_id) values ('${TB}', '${OB}', '${FB}');
insert into app.file_object (id, tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher) values
  ('${u('f3')}', '${TA}', '${PA}', 'excel_import', 'k/a2', 'application/vnd.ms-excel', 10, 60, '${KA}', ${sha('dd')});
insert into app.excel_import_job (tenant_id, user_id, file_id) values ('${TA}', '${PA}', '${u('f3')}');
`;
