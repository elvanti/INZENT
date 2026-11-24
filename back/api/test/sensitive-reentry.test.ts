import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { encryptField, uuidV7 } from '@bozone/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// FN-057(N31 (b) 지연 재수집): 재입력 표시는 잃은 DEK가 아닌 키로 새 값을 저장한 같은 트랜잭션에서만 닫힌다. 값 없이 닫는 API는 없다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
let Q: KeyedUser;
const text = (s: string) => new TextEncoder().encode(s);
const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const seal = (type: number, s = '메모') => encryptFor(t, P.token, tenantId, P.userId, text(s), type);
const list = async (type: string, id: string, token = P.token) => call('GET', `/sensitive-reentries?entityType=${type}&entityId=${id}`, token);
const fields = async (type: string, id: string) => (await list(type, id)).json().items.map((x: { field: string }) => x.field).sort();
/** 운영에서는 DEFINER 함수만 만든다. 여기서는 잃은 DEK에 건너뛰기 표식이 있는 상태를 직접 만든다 */
async function mark(type: string, id: string, field: string, dekId: string) {
  await t.pg.exec(`set session_replication_role = replica`);
  await t.pg.query(
    `insert into app.sensitive_reentry (tenant_id, owner_user_id, entity_type, entity_id, field, lost_data_key_id, lost_generation)
     values ($1, $2, $3, $4, $5, $6, 1)`,
    [tenantId, P.userId, type, id, field, dekId],
  );
  await t.pg.exec(`set session_replication_role = origin`);
}
const audits = async (id: string) =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log where action = 'reentry_resolved' and entity_id = $1`, [id])).rows[0]!.n;
const version = async (id: string) => (await t.pg.query<{ v: number }>(`select version v from app.customer where id = $1`, [id])).rows[0]!.v;
async function lostCustomer(markRrn = false) {
  const id = (await call('POST', '/customers', P.token, { id: uuidV7(), fields: { name: '홍길동' } })).json().id as string;
  const s = await seal(ENC_FIELD_TYPE_IDS.medical_note);
  expect((await call('PUT', `/customers/${id}/sensitive`, P.token, { version: await version(id), dataKey: s.dataKey, medicalNoteEnc: b64(s.envelope) })).statusCode).toBe(200);
  await mark('customer', id, 'medical_note_enc', s.dek.id);
  if (markRrn) await mark('customer', id, 'rrn_enc', s.dek.id);
  return { id, dek: s.dek };
}

beforeAll(async () => {
  t = await startTestApp();
  const a = await orgWithKeyedPlanner(t, 'sr');
  tenantId = a.tenantId;
  P = a.planner;
  Q = (await orgWithKeyedPlanner(t, 'sr-q')).planner;
  const tpl = readFileSync(new URL('../../../data/claim-templates/pet/v2.json', import.meta.url), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('pet', 2, 'published', $1::jsonb, now())`, [tpl]);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('고객 재입력', () => {
  it('새 키로 저장하면 그 필드만 닫히고 감사 1건, 다른 필드는 남는다', async () => {
    const { id } = await lostCustomer(true);
    expect(await fields('customer', id)).toEqual(['medical_note_enc', 'rrn_enc']);
    const s = await seal(ENC_FIELD_TYPE_IDS.medical_note);
    const r = await call('PUT', `/customers/${id}/sensitive`, P.token, { version: await version(id), dataKey: s.dataKey, medicalNoteEnc: b64(s.envelope) });
    expect(r.statusCode).toBe(200);
    expect(await fields('customer', id)).toEqual(['rrn_enc']);
    expect(await audits(id)).toBe(1);
    const row = (await t.pg.query<{ v: string }>(`select resolved_via v from app.sensitive_reentry where entity_id = $1 and field = 'medical_note_enc'`, [id])).rows[0]!;
    expect(row.v).toBe('planner_input');
  });

  it('잃은 DEK로 다시 쓰거나 null로 지우면 닫히지 않는다', async () => {
    const { id, dek } = await lostCustomer();
    const again = await encryptField(dek, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, text('x'));
    expect((await call('PUT', `/customers/${id}/sensitive`, P.token, { version: await version(id), medicalNoteEnc: b64(again) })).statusCode).toBe(200);
    expect((await call('PUT', `/customers/${id}/sensitive`, P.token, { version: await version(id), medicalNoteEnc: null })).statusCode).toBe(200);
    expect(await fields('customer', id)).toEqual(['medical_note_enc']);
    expect(await audits(id)).toBe(0);
  });

  it('새로 등록하지 않은 다른 기존 DEK로 쓰면(복구 불가일 수 있다) 저장은 되지만 닫히지 않는다', async () => {
    const { id } = await lostCustomer();
    const other = (await lostCustomer()).dek;
    const e = await encryptField(other, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, text('x'));
    expect((await call('PUT', `/customers/${id}/sensitive`, P.token, { version: await version(id), medicalNoteEnc: b64(e) })).statusCode).toBe(200);
    expect(await fields('customer', id)).toEqual(['medical_note_enc']);
  });

  it('저장이 실패하면(version 충돌) 표시도 그대로다', async () => {
    const { id } = await lostCustomer();
    const s = await seal(ENC_FIELD_TYPE_IDS.medical_note);
    expect((await call('PUT', `/customers/${id}/sensitive`, P.token, { version: 999, dataKey: s.dataKey, medicalNoteEnc: b64(s.envelope) })).statusCode).toBe(409);
    expect(await fields('customer', id)).toEqual(['medical_note_enc']);
  });

  it('다른 조직은 빈 목록, 응답은 no-store이고 키 id를 담지 않는다', async () => {
    const { id } = await lostCustomer();
    expect((await list('customer', id, Q.token)).json().items).toEqual([]);
    const r = await list('customer', id);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(Object.keys(r.json().items[0]).sort()).toEqual(['createdAt', 'field']);
  });
});

describe('청구 재입력', () => {
  it('민감 값을 새 키로 저장하면 닫히고, 비민감만 고치면 그대로다', async () => {
    const base = { signMode: 'in_person', insuredName: '홍길동', values: { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] } };
    const s = await seal(ENC_FIELD_TYPE_IDS.claim_values, '{"diagnosis":"a"}');
    const c = (await call('POST', '/claims', P.token, { ...base, line: 'pet', valuesEnc: b64(s.envelope), dataKey: s.dataKey })).json();
    await mark('claim', c.id, 'values_enc', s.dek.id);
    const u = await call('PATCH', `/claims/${c.id}`, P.token, { ...base, version: c.version });
    expect(u.statusCode).toBe(200);
    expect(await fields('claim', c.id)).toEqual(['values_enc']);
    const n = await seal(ENC_FIELD_TYPE_IDS.claim_values, '{"diagnosis":"b"}');
    expect((await call('PATCH', `/claims/${c.id}`, P.token, { ...base, version: u.json().version, valuesEnc: b64(n.envelope), dataKey: n.dataKey })).statusCode).toBe(200);
    expect(await fields('claim', c.id)).toEqual([]);
    expect(await audits(c.id)).toBe(1);
  });
});

describe('파일 재입력(증권·청구 첨부·동의 증빙)', () => {
  type Dek = Awaited<ReturnType<typeof seal>>['dek'];
  /** 암호화 파일 등록·업로드. reuse를 주면 그 (잃은) DEK를 다시 쓴다 */
  async function file(purpose: string, reuse?: Dek) {
    const s = reuse ? null : await seal(ENC_FIELD_TYPE_IDS.file, `파일 ${uuidV7()}`);
    const env = s ? s.envelope : await encryptField(reuse!, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.file }, text(uuidV7()));
    const r = await call('POST', '/files', P.token, {
      purpose, mime: 'image/jpeg', sizeBytes: 1, cipherBytes: env.length, sha256Cipher: createHash('sha256').update(env).digest('hex'),
      ...(s ? { dataKey: s.dataKey } : { dataKeyId: reuse!.id }),
    });
    expect(r.statusCode).toBe(201);
    const id = r.json().fileId as string;
    const up = await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.token), 'content-type': 'application/octet-stream' }, payload: Buffer.from(env) });
    expect(up.statusCode).toBe(204);
    return { id, dek: (s?.dek ?? reuse)! };
  }
  const isOpen = async (fileId: string) =>
    (await t.pg.query(`select 1 from app.sensitive_reentry where entity_id = $1 and resolved_at is null`, [fileId])).rows.length === 1;
  const customer = async (name: string) => (await call('POST', '/customers', P.token, { id: uuidV7(), fields: { name } })).json().id as string;
  async function certified(cid: string) {
    const p = (await call('POST', `/customers/${cid}/policies`, P.token, { productName: '건강', contractorCustomerId: cid, insuredCustomerId: cid })).json();
    const lost = await file('policy_certificate');
    const r = (await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: lost.id })).json();
    await mark('file_object', lost.id, 'content', lost.dek.id);
    return { p: r as { id: string; version: number }, lost };
  }

  it('증권: 새 파일로 바꾸면 닫힌다(고객 목록 refId = 계약). 잃은 DEK를 다시 쓴 파일로는 닫히지 않는다', async () => {
    const cid = await customer('김증권');
    const { p: p0, lost } = await certified(cid);
    let p = p0;
    expect((await list('customer', cid)).json().items).toEqual([{ field: 'policy_certificate', createdAt: expect.any(String), refId: p.id }]);
    const same = await file('policy_certificate', lost.dek);
    p = (await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: same.id })).json();
    expect(await isOpen(lost.id)).toBe(true);
    // 바꾼 파일(같은 잃은 DEK)에는 표시가 없으므로 목록에서는 빠지지만, 원래 파일의 표시는 열려 있다
    p = (await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: lost.id })).json();
    expect(await fields('customer', cid)).toEqual(['policy_certificate']);
    const fresh = await file('policy_certificate');
    expect((await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: fresh.id })).statusCode).toBe(200);
    expect(await fields('customer', cid)).toEqual([]);
    expect(await isOpen(lost.id)).toBe(false);
    expect(await audits(lost.id)).toBe(1);
  });

  it('증권: 떼기만 하면 닫히지 않는다', async () => {
    const { p, lost } = await certified(await customer('박증권'));
    expect((await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: null })).statusCode).toBe(200);
    expect(await isOpen(lost.id)).toBe(true);
  });

  it('청구 첨부: 바꾸기는 같은 순서에 넣고 닫는다. 없는 첨부는 404, 삭제만으로는 닫히지 않는다', async () => {
    const base = { signMode: 'in_person', insuredName: '홍길동', values: { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] } };
    const c = (await call('POST', '/claims', P.token, { ...base, line: 'pet' })).json();
    const a1 = await file('claim_attachment');
    const a2 = await file('claim_attachment');
    expect((await call('POST', `/claims/${c.id}/attachments`, P.token, { fileId: a1.id })).statusCode).toBe(201);
    const items = (await call('POST', `/claims/${c.id}/attachments`, P.token, { fileId: a2.id })).json().items as { id: string }[];
    await mark('file_object', a1.id, 'content', a1.dek.id);
    await mark('file_object', a2.id, 'content', a2.dek.id);
    const refs = async () => (await list('claim', c.id)).json().items.map((i: { field: string; refId: string }) => `${i.field}:${i.refId}`).sort();
    expect(await refs()).toEqual([`claim_attachment:${items[0]!.id}`, `claim_attachment:${items[1]!.id}`].sort());
    const n = await file('claim_attachment');
    const missing = await call('POST', `/claims/${c.id}/attachments`, P.token, { fileId: n.id, replacesAttachmentId: uuidV7() });
    expect(missing.statusCode).toBe(404);
    const r = await call('POST', `/claims/${c.id}/attachments`, P.token, { fileId: n.id, kind: 'fax_memo', replacesAttachmentId: items[0]!.id });
    expect(r.statusCode).toBe(201);
    expect(r.json().items.map((x: { fileId: string; pageOrder: number; kind: string }) => [x.fileId, x.pageOrder, x.kind])).toEqual([
      [n.id, 1, 'fax_memo'],
      [a2.id, 2, 'document'],
    ]);
    expect(await refs()).toEqual([`claim_attachment:${items[1]!.id}`]);
    expect(await audits(a1.id)).toBe(1);
    const del = await t.app.inject({ method: 'DELETE', url: `/v1/claims/${c.id}/attachments/${items[1]!.id}`, headers: bearer(P.token) });
    expect(del.statusCode).toBe(200);
    expect(await refs()).toEqual([]);
    expect(await isOpen(a2.id)).toBe(true);
  });

  it('동의 증빙: 한 파일을 쓰는 동의 종류를 모두 새 증빙으로 다시 받아야 닫힌다', async () => {
    const docs: string[] = [];
    for (const type of ['collect_use', 'third_party']) {
      const id = uuidV7();
      await t.pg.query(
        `insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, effective_at) values ($1, $2, 'reentry-1', $3, 'k', '2026-01-01')`,
        [id, type, Buffer.alloc(32, 3)],
      );
      docs.push(id);
    }
    const cid = await customer('이동의');
    const rec = (doc: string, evidenceFileId: string) =>
      call('POST', `/customers/${cid}/consents`, P.fresh, { consentDocumentId: doc, granted: true, method: 'paper_upload', evidenceFileId });
    const lost = await file('consent_evidence');
    for (const d of docs) expect((await rec(d, lost.id)).statusCode).toBe(201);
    await mark('file_object', lost.id, 'content', lost.dek.id);
    expect(await fields('customer', cid)).toEqual(['consent_evidence', 'consent_evidence']);
    const fresh = await file('consent_evidence');
    expect((await rec(docs[0]!, fresh.id)).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(true);
    expect((await rec(docs[1]!, fresh.id)).statusCode).toBe(201);
    expect(await fields('customer', cid)).toEqual([]);
    expect(await audits(lost.id)).toBe(1);
  });
});
