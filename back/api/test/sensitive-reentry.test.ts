import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { encryptField, uuidV7 } from '@bozone/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PW, b64, bearer, encryptFor, mailToken, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// FN-057(N31 (b) 지연 재수집): 재입력 표시는 잃은 DEK가 아닌 키로 새 값을 저장한 같은 트랜잭션에서만 닫힌다. 값 없이 닫는 API는 없다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
let Q: KeyedUser;
let ownerToken: string;
let assistant: string;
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
  ownerToken = a.ownerToken;
  // P에 배정한 assistant(대리 입력 경로)
  await call('POST', '/tenant/invitations', ownerToken, { email: 'as-sr@k.com', role: 'assistant' });
  const inv = mailToken(t.mails.at(-1)!);
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'as-sr@k.com', password: PW, name: 'as' } });
  let tok = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'as-sr@k.com', password: PW } })).json().accessToken as string;
  await call('POST', '/auth/invitations/accept', tok, { token: inv });
  tok = (await call('POST', '/me/active-tenant', tok, { tenantId })).json().accessToken as string;
  await t.pg.query(`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values ($1, $2, $3)`, [tenantId, s.json().userId, P.userId]);
  assistant = tok;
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
  /** 암호화 파일 등록·업로드. reuse를 주면 그 (잃은) DEK를 다시 쓴다. upload=false면 본문은 올리지 않는다. as는 대리(배정 assistant) 토큰 */
  async function file(purpose: string, o: { reuse?: Dek; upload?: boolean; as?: string } = {}) {
    const tok = o.as ?? P.token;
    const s = o.reuse ? null : await encryptFor(t, tok, tenantId, P.userId, text(`파일 ${uuidV7()}`), ENC_FIELD_TYPE_IDS.file);
    // assistant에게는 recipient-keys의 세대가 보이지 않는다(key_generation self_read) — 담당 planner의 현재 세대를 넣는다
    if (s && o.as)
      s.dataKey.generation = (await t.pg.query<{ g: number }>(`select generation g from app.key_generation where user_id = $1 and status = 'active'`, [P.userId])).rows[0]!.g;
    const env = s ? s.envelope : await encryptField(o.reuse!, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.file }, text(uuidV7()));
    const r = await call('POST', '/files', tok, {
      purpose, mime: 'image/jpeg', sizeBytes: 1, cipherBytes: env.length, sha256Cipher: createHash('sha256').update(env).digest('hex'),
      ownerUserId: P.userId, ...(s ? { dataKey: s.dataKey } : { dataKeyId: o.reuse!.id }),
    });
    expect(r.statusCode, r.body).toBe(201);
    const id = r.json().fileId as string;
    if (o.upload !== false) {
      const up = await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(tok), 'content-type': 'application/octet-stream' }, payload: Buffer.from(env) });
      expect(up.statusCode).toBe(204);
    }
    return { id, dek: (s?.dek ?? o.reuse)! };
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
  const base = { signMode: 'in_person', insuredName: '홍길동', values: { claim_type: 'new', pet_name: '초코', pet_accident_type: 'disease', claim_collateral: ['medical_expense'] } };
  const newClaim = async () => (await call('POST', '/claims', P.token, { ...base, line: 'pet' })).json() as { id: string };
  const attach = async (claimId: string, body: object, token = P.token) => call('POST', `/claims/${claimId}/attachments`, token, body);
  /** 잃은 파일 하나를 첨부한 청구(lost를 주면 그 파일을 다시 첨부) */
  async function lostAttachment(lost?: Awaited<ReturnType<typeof file>>) {
    const c = await newClaim();
    const f = lost ?? (await file('claim_attachment'));
    const items = (await attach(c.id, { fileId: f.id })).json().items as { id: string }[];
    if (!lost) await mark('file_object', f.id, 'content', f.dek.id);
    return { c, lost: f, att: items[0]!.id };
  }
  const refs = async (claimId: string, token = P.token) =>
    (await list('claim', claimId, token)).json().items.map((i: { field: string; refId: string }) => `${i.field}:${i.refId}`).sort();
  let consentDocs: string[] | undefined;
  async function docs() {
    if (consentDocs) return consentDocs;
    consentDocs = [];
    for (const type of ['collect_use', 'third_party']) {
      const id = uuidV7();
      await t.pg.query(
        `insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, effective_at) values ($1, $2, 'reentry-1', $3, 'k', '2026-01-01')`,
        [id, type, Buffer.alloc(32, 3)],
      );
      consentDocs.push(id);
    }
    return consentDocs;
  }
  const rec = (cid: string, doc: string, evidenceFileId: string) =>
    call('POST', `/customers/${cid}/consents`, P.fresh, { consentDocumentId: doc, granted: true, method: 'paper_upload', evidenceFileId });

  it('증권: 새 파일로 바꾸면 닫힌다(고객 목록 refId = 계약, 감사 meta에 자리·새 파일). 잃은 DEK를 다시 쓴 파일로는 닫히지 않는다', async () => {
    const cid = await customer('김증권');
    const { p: p0, lost } = await certified(cid);
    let p = p0;
    expect((await list('customer', cid)).json().items).toEqual([{ field: 'policy_certificate', createdAt: expect.any(String), refId: p.id }]);
    const same = await file('policy_certificate', { reuse: lost.dek });
    p = (await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: same.id })).json();
    expect(await isOpen(lost.id)).toBe(true);
    p = (await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: lost.id })).json();
    expect(await fields('customer', cid)).toEqual(['policy_certificate']);
    const fresh = await file('policy_certificate');
    expect((await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: fresh.id })).statusCode).toBe(200);
    expect(await fields('customer', cid)).toEqual([]);
    expect(await isOpen(lost.id)).toBe(false);
    expect(await audits(lost.id)).toBe(1);
    const meta = (await t.pg.query(`select meta from audit.audit_log where action = 'reentry_resolved' and entity_id = $1`, [lost.id])).rows[0];
    expect(meta).toEqual({ meta: { method: 'planner_input', slot: 'policy_certificate', slot_id: p.id, new_file_id: fresh.id } });
  });

  it('증권: 떼기만 하면 닫히지 않고, 같은 파일을 쓰는 다른 계약이 남아 있으면 바꿔도 닫히지 않는다(M1)', async () => {
    const cid = await customer('박증권');
    const { p, lost } = await certified(cid);
    expect((await call('PUT', `/policies/${p.id}/certificate`, P.token, { version: p.version, fileId: null })).statusCode).toBe(200);
    expect(await isOpen(lost.id)).toBe(true);
    const { p: a, lost: shared } = await certified(cid);
    const b0 = (await call('POST', `/customers/${cid}/policies`, P.token, { productName: '암', contractorCustomerId: cid, insuredCustomerId: cid })).json();
    const b = (await call('PUT', `/policies/${b0.id}/certificate`, P.token, { version: b0.version, fileId: shared.id })).json();
    expect((await call('PUT', `/policies/${a.id}/certificate`, P.token, { version: a.version, fileId: (await file('policy_certificate')).id })).statusCode).toBe(200);
    expect(await isOpen(shared.id)).toBe(true);
    expect((await list('customer', cid)).json().items.map((i: { refId: string }) => i.refId)).toEqual([b.id]);
    expect((await call('PUT', `/policies/${b.id}/certificate`, P.token, { version: b.version, fileId: (await file('policy_certificate')).id })).statusCode).toBe(200);
    expect(await isOpen(shared.id)).toBe(false);
  });

  it('청구 첨부: 바꾸기는 같은 순서에 넣고 닫는다. 없는 첨부는 404, 재전송은 같은 목록, 다른 첨부의 파일로는 409, 삭제만으로는 닫히지 않는다', async () => {
    const c = await newClaim();
    const a1 = await file('claim_attachment');
    const a2 = await file('claim_attachment');
    expect((await attach(c.id, { fileId: a1.id })).statusCode).toBe(201);
    const items = (await attach(c.id, { fileId: a2.id })).json().items as { id: string }[];
    await mark('file_object', a1.id, 'content', a1.dek.id);
    await mark('file_object', a2.id, 'content', a2.dek.id);
    expect(await refs(c.id)).toEqual([`claim_attachment:${items[0]!.id}`, `claim_attachment:${items[1]!.id}`].sort());
    const n = await file('claim_attachment');
    expect((await attach(c.id, { fileId: n.id, replacesAttachmentId: uuidV7() })).statusCode).toBe(404);
    const r = await attach(c.id, { fileId: n.id, kind: 'fax_memo', replacesAttachmentId: items[0]!.id });
    expect(r.statusCode).toBe(201);
    expect(r.json().items.map((x: { fileId: string; pageOrder: number; kind: string }) => [x.fileId, x.pageOrder, x.kind])).toEqual([
      [n.id, 1, 'fax_memo'],
      [a2.id, 2, 'document'],
    ]);
    expect(await refs(c.id)).toEqual([`claim_attachment:${items[1]!.id}`]);
    expect(await audits(a1.id)).toBe(1);
    expect((await attach(c.id, { fileId: n.id, kind: 'fax_memo', replacesAttachmentId: items[0]!.id })).statusCode).toBe(201);
    expect((await attach(c.id, { fileId: n.id, kind: 'fax_memo', replacesAttachmentId: items[1]!.id })).json().error.code).toBe('already_attached');
    const del = await t.app.inject({ method: 'DELETE', url: `/v1/claims/${c.id}/attachments/${items[1]!.id}`, headers: bearer(P.token) });
    expect(del.statusCode).toBe(200);
    expect(await refs(c.id)).toEqual([]);
    expect(await isOpen(a2.id)).toBe(true);
  });

  it('청구 첨부: 같은 파일을 첨부한 다른 진행 중 청구가 남아 있으면 닫지 않는다(M1)', async () => {
    const { c: a, lost, att: aa } = await lostAttachment();
    const { c: b, att: ba } = await lostAttachment(lost);
    expect((await attach(a.id, { fileId: (await file('claim_attachment')).id, replacesAttachmentId: aa })).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(true);
    expect(await refs(b.id)).toEqual([`claim_attachment:${ba}`]);
    expect((await attach(b.id, { fileId: (await file('claim_attachment')).id, replacesAttachmentId: ba })).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(false);
  });

  it('청구 첨부: 본문을 올리지 않은 새 파일로 바꾸면 409 documents_not_uploaded, 표시·첨부는 그대로(M2)', async () => {
    const { c, lost, att } = await lostAttachment();
    const r = await attach(c.id, { fileId: (await file('claim_attachment', { upload: false })).id, replacesAttachmentId: att });
    expect(r.json().error.code).toBe('documents_not_uploaded');
    expect(await isOpen(lost.id)).toBe(true);
    expect(await refs(c.id)).toEqual([`claim_attachment:${att}`]);
  });

  it('청구 첨부: 표시보다 먼저 만든 키의 파일로는 닫히지 않는다', async () => {
    const early = await file('claim_attachment');
    const { c, lost, att } = await lostAttachment();
    expect((await attach(c.id, { fileId: early.id, replacesAttachmentId: att })).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(true);
  });

  it('청구 첨부: draft가 아니면 409 claim_locked·표시 유지, 바꾸면 기존 서명은 무효(D-054)', async () => {
    const locked = await lostAttachment();
    await t.pg.exec(`set session_replication_role = replica`);
    await t.pg.query(`update app.claim set status = 'awaiting_signature' where id = $1`, [locked.c.id]);
    await t.pg.exec(`set session_replication_role = origin`);
    const r = await attach(locked.c.id, { fileId: (await file('claim_attachment')).id, replacesAttachmentId: locked.att });
    expect(r.json().error.code).toBe('claim_locked');
    expect(await isOpen(locked.lost.id)).toBe(true);

    const { c, lost, att } = await lostAttachment();
    const sig = await call('POST', `/claims/${c.id}/signatures`, P.token, { partyRole: 'insured', signerName: '홍길동', imageFileId: (await file('signature_image')).id, previewSha256: 'a'.repeat(64) });
    expect(sig.statusCode, sig.body).toBe(201);
    expect((await attach(c.id, { fileId: (await file('claim_attachment')).id, replacesAttachmentId: att })).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(false);
    const sigs = (await call('GET', `/claims/${c.id}/signatures`, P.token)).json().items as { invalidatedAt: string | null }[];
    expect(sigs.length).toBeGreaterThan(0);
    expect(sigs.every((s) => s.invalidatedAt !== null)).toBe(true);
  });

  it('권한: 다른 조직은 파일 표시를 못 보고 404, 쓸 수 없는 같은 조직 사용자의 바꾸기는 403(L3), 배정 assistant는 닫을 수 있다', async () => {
    const { c, lost, att } = await lostAttachment();
    expect(await refs(c.id, Q.token)).toEqual([]);
    const cid = await customer('정격리');
    await certified(cid);
    expect((await list('customer', cid, Q.token)).json().items).toEqual([]);
    const nf = await file('claim_attachment');
    expect((await attach(c.id, { fileId: nf.id, replacesAttachmentId: att }, Q.token)).statusCode).toBe(404);
    expect((await attach(c.id, { fileId: nf.id, replacesAttachmentId: att }, ownerToken)).statusCode).toBe(403);
    expect(await isOpen(lost.id)).toBe(true);
    expect(await refs(c.id, assistant)).toEqual([`claim_attachment:${att}`]);
    const af = await file('claim_attachment', { as: assistant });
    const r = await attach(c.id, { fileId: af.id, replacesAttachmentId: att }, assistant);
    expect(r.statusCode, r.body).toBe(201);
    expect(await isOpen(lost.id)).toBe(false);
  });

  it('동의 증빙: 한 파일을 쓰는 동의 종류를 모두 새 증빙으로 다시 받아야 닫힌다', async () => {
    const d = await docs();
    const cid = await customer('이동의');
    const lost = await file('consent_evidence');
    for (const x of d) expect((await rec(cid, x, lost.id)).statusCode).toBe(201);
    await mark('file_object', lost.id, 'content', lost.dek.id);
    expect(await fields('customer', cid)).toEqual(['consent_evidence', 'consent_evidence']);
    const fresh = await file('consent_evidence');
    expect((await rec(cid, d[0]!, fresh.id)).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(true);
    expect((await rec(cid, d[1]!, fresh.id)).statusCode).toBe(201);
    expect(await fields('customer', cid)).toEqual([]);
    expect(await audits(lost.id)).toBe(1);
  });

  it('동의 증빙: 본문 미업로드 증빙은 409(M2), 철회된 동의만 쓰던 증빙은 관계없는 기록으로 닫히지 않는다(L1)', async () => {
    const d = await docs();
    const cid = await customer('최철회');
    expect((await rec(cid, d[0]!, (await file('consent_evidence', { upload: false })).id)).json().error.code).toBe('documents_not_uploaded');
    const lost = await file('consent_evidence');
    const r0 = (await rec(cid, d[0]!, lost.id)).json().id as string;
    await mark('file_object', lost.id, 'content', lost.dek.id);
    expect((await call('POST', `/consents/${r0}/revoke`, P.fresh)).statusCode).toBe(204);
    expect((await rec(cid, d[1]!, (await file('consent_evidence')).id)).statusCode).toBe(201);
    expect((await rec(cid, d[0]!, (await file('consent_evidence')).id)).statusCode).toBe(201);
    expect(await isOpen(lost.id)).toBe(true);
  });
});
