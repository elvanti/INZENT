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
    const { readFileSync } = await import('node:fs');
    const tpl = readFileSync(new URL('../../../data/claim-templates/pet/v2.json', import.meta.url), 'utf8');
    await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('pet', 2, 'published', $1::jsonb, now())`, [tpl]);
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
