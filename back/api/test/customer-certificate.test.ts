import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// FN-061: 보험 계약에 증권 파일(브라우저 암호화) 연결. 용도·담당자·업로드 여부를 확인한다
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let P: KeyedUser;
let Q: KeyedUser;
let customerId: string;
const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
async function file(purpose = 'policy_certificate', upload = true, mime = 'application/pdf') {
  const plain = new TextEncoder().encode('증권 PDF 본문');
  const e = await encryptFor(t, P.token, tenantId, P.userId, plain, 7);
  const r = await call('POST', '/files', P.token, {
    purpose, mime, sizeBytes: plain.length, cipherBytes: e.envelope.length,
    sha256Cipher: createHash('sha256').update(e.envelope).digest('hex'), dataKey: e.dataKey,
  });
  expect(r.statusCode).toBe(201);
  const id = r.json().fileId as string;
  if (upload)
    expect(
      (await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.token), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) })).statusCode,
    ).toBe(204);
  return id;
}
let n = 0;
const policy = async () =>
  (await call('POST', `/customers/${customerId}/policies`, P.token, { productName: `건강보험 ${++n}`, contractorCustomerId: customerId, insuredCustomerId: customerId })).json() as { id: string; version: number };
const put = (id: string, body: object, token = P.token) => call('PUT', `/policies/${id}/certificate`, token, body);

beforeAll(async () => {
  t = await startTestApp();
  const a = await orgWithKeyedPlanner(t, 'pc');
  ({ tenantId, ownerToken, planner: P } = a);
  Q = (await orgWithKeyedPlanner(t, 'pc-q')).planner;
  customerId = (await call('POST', '/customers', P.token, { fields: { name: '홍길동' } })).json().id;
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('증권 파일', () => {
  it('연결 → 목록에 fileId·mime, 해제 → null, 낡은 version 409', async () => {
    const p = await policy();
    const f = await file();
    const r = await put(p.id, { version: p.version, fileId: f });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ certificate: { fileId: f, mime: 'application/pdf' }, version: p.version + 1 });
    const l = (await call('GET', `/customers/${customerId}/policies`, P.token)).json().items.find((x: { id: string }) => x.id === p.id);
    expect(l.certificate).toEqual({ fileId: f, mime: 'application/pdf' });
    expect((await put(p.id, { version: p.version, fileId: null })).json().error.code).toBe('version_conflict');
    expect((await put(p.id, { version: p.version + 1, fileId: null })).json().certificate).toBeNull();
    const a = await t.pg.query(`select meta from audit.audit_log where action = 'delete' and entity_type = 'file_object' and entity_id = $1`, [f]);
    expect(a.rows).toEqual([{ meta: { reason: 'certificate_detached' } }]);
  });
  it('다른 용도·없는 파일 404, 올리지 않은 파일 409, 계약은 그대로', async () => {
    const p = await policy();
    expect((await put(p.id, { version: p.version, fileId: await file('claim_attachment') })).statusCode).toBe(404);
    expect((await put(p.id, { version: p.version, fileId: await file('policy_certificate', true, 'text/html') })).statusCode).toBe(404);
    expect((await put(p.id, { version: p.version, fileId: '99999999-9999-4999-8999-999999999999' })).statusCode).toBe(404);
    expect((await put(p.id, { version: p.version, fileId: await file('policy_certificate', false) })).json().error.code).toBe('documents_not_uploaded');
    const l = (await call('GET', `/customers/${customerId}/policies`, P.token)).json().items.find((x: { id: string }) => x.id === p.id);
    expect(l).toMatchObject({ certificate: null, version: p.version });
  });
  it('조직 owner는 403, 다른 조직은 404', async () => {
    const p = await policy();
    const f = await file();
    expect((await put(p.id, { version: p.version, fileId: f }, ownerToken)).statusCode).toBe(403);
    expect((await put(p.id, { version: p.version, fileId: f }, Q.token)).statusCode).toBe(404);
  });
  it('삭제된 고객의 계약에는 걸 수 없다', async () => {
    const c = (await call('POST', '/customers', P.token, { fields: { name: '김삭제' } })).json().id;
    const p = (await call('POST', `/customers/${c}/policies`, P.token, { productName: 'x', contractorCustomerId: c, insuredCustomerId: c })).json();
    const f = await file();
    expect((await call('DELETE', `/customers/${c}`, P.token)).statusCode).toBe(204);
    expect((await put(p.id, { version: p.version, fileId: f })).statusCode).toBe(404);
  });
  it('삭제(키 파기 포함)된 파일은 certificate null', async () => {
    const p = await policy();
    const f = await file();
    await put(p.id, { version: p.version, fileId: f });
    await t.pg.query(`update app.file_object set deleted_at = now() where id = $1`, [f]);
    const l = (await call('GET', `/customers/${customerId}/policies`, P.token)).json().items.find((x: { id: string }) => x.id === p.id);
    expect(l.certificate).toBeNull();
  });
});
