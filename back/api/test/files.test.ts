import { createHash } from 'node:crypto';
import { decryptField, unwrapDek } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// 암호문 파일(TASK-065·064 공통): 등록(메타 + DEK 래핑본) → 본문 업로드(헤더·해시 검사) → 내려받기 → 기기 키로 복호화
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let P: KeyedUser;
const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, ...new Array<number>(200).fill(7)]);
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, ownerToken, planner: P } = await orgWithKeyedPlanner(t, 'f'));
}, 180_000);
afterAll(async () => {
  await t?.close();
});

const register = (token: string, body: Record<string, unknown>) =>
  t.app.inject({ method: 'POST', url: '/v1/files', headers: bearer(token), payload: body });
const upload = (token: string, id: string, bytes: Uint8Array) =>
  t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(token), 'content-type': 'application/octet-stream' }, payload: Buffer.from(bytes) });

describe('파일 등록·업로드·복호화', () => {
  let fileId: string;
  let envelope: Uint8Array;

  it('등록 → 본문 업로드 → 내려받은 암호문을 기기 래핑본으로 풀어 복호화하면 원본', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, PNG, 7);
    envelope = e.envelope;
    const r = await register(P.fresh, { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: PNG.length, cipherBytes: envelope.length, sha256Cipher: hex(envelope), pageCount: 1, dataKey: e.dataKey });
    expect(r.statusCode).toBe(201);
    fileId = r.json().fileId;
    expect((await upload(P.fresh, fileId, envelope)).statusCode).toBe(204);
    expect((await upload(P.fresh, fileId, envelope)).statusCode).toBe(204); // 같은 내용 재업로드 멱등
    const got = await t.app.inject({ method: 'GET', url: `/v1/files/${fileId}/content`, headers: bearer(P.fresh) });
    expect(new Uint8Array(got.rawPayload)).toEqual(envelope);
    const k = (await t.app.inject({ method: 'GET', url: `/v1/files/${fileId}/key`, headers: bearer(P.fresh) })).json();
    const dek = await unwrapDek({ alg: k.alg, enc: unb64(k.enc), wrappedDek: unb64(k.wrappedDek) }, { deviceKeyId: P.deviceId, keyPair: P.kp }, { tenantId, dataKeyId: k.dataKeyId });
    expect(await decryptField(dek, { tenantId, fieldTypeId: 7 }, new Uint8Array(got.rawPayload))).toEqual(PNG);
  });

  it('본문이 등록값과 다르면 400(크기·해시), 다른 종류·키의 봉투도 400', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, PNG, 7);
    const id = (await register(P.fresh, { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: PNG.length, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey })).json().fileId;
    const tampered = e.envelope.slice();
    tampered[40] = tampered[40]! ^ 1;
    expect((await upload(P.fresh, id, tampered)).json().error.code).toBe('content_mismatch');
    const other = await encryptFor(t, P.fresh, tenantId, P.userId, PNG, 4); // 종류 4(병력 메모)
    const id2 = (await register(P.fresh, { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: PNG.length, cipherBytes: other.envelope.length, sha256Cipher: hex(other.envelope), dataKey: other.dataKey })).json().fileId;
    expect((await upload(P.fresh, id2, other.envelope)).json().error.code).toBe('bad_envelope');
  });

  it('청구 문서 용도는 이 경로로 등록 불가(민감 경로 전용), DEK 없이 등록 불가', async () => {
    expect((await register(P.fresh, { purpose: 'claim_document', mime: 'application/pdf', sizeBytes: 1, cipherBytes: 60, sha256Cipher: '0'.repeat(64), dataKeyId: '00000000-0000-4000-8000-000000000000' })).statusCode).toBe(400);
    expect((await register(P.fresh, { purpose: 'claim_attachment', mime: 'image/png', sizeBytes: 1, cipherBytes: 60, sha256Cipher: '0'.repeat(64) })).statusCode).toBe(400);
  });

  it('owner는 암호문은 받을 수 있지만(열람 범위) 복호화 키는 못 받는다(기기·소유자 전용)', async () => {
    expect((await t.app.inject({ method: 'GET', url: `/v1/files/${fileId}/content`, headers: bearer(ownerToken) })).statusCode).toBe(200);
    expect((await t.app.inject({ method: 'GET', url: `/v1/files/${fileId}/key`, headers: bearer(ownerToken) })).json().error.code).toBe('device_required');
  });
});

it('20MiB 원본의 봉투까지 등록하고 업로드한다. 원본 또는 암호문 초과는 거부한다', async () => {
  const n = 20 * 1024 * 1024;
  const plain = new Uint8Array(n);
  plain.set(PNG);
  const e = await encryptFor(t, P.fresh, tenantId, P.userId, plain, 7);
  expect(e.envelope.length).toBe(n + 49);
  const body = {
    purpose: 'claim_attachment',
    mime: 'image/png',
    sizeBytes: n,
    cipherBytes: e.envelope.length,
    sha256Cipher: hex(e.envelope),
    pageCount: 1,
    dataKey: e.dataKey,
  };
  expect((await register(P.fresh, { ...body, sizeBytes: n + 1 })).statusCode).toBe(400);
  expect((await register(P.fresh, { ...body, cipherBytes: n + 50 })).statusCode).toBe(400);
  const r = await register(P.fresh, body);
  expect(r.statusCode).toBe(201);
  expect((await upload(P.fresh, r.json().fileId, e.envelope)).statusCode).toBe(204);
});
