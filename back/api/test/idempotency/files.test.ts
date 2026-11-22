import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-4): registerFile·uploadFileContent 재전송.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const call = (method: 'POST' | 'PUT', url: string, payload?: unknown, headers: Record<string, string> = {}) =>
  t.app.inject({ method, url: `/v1${url}`, headers: { ...bearer(P.fresh), ...headers }, payload: payload as object | undefined });
const fileRows = async () => (await t.pg.query<{ n: number }>(`select count(*)::int n from app.file_object`)).rows[0]!.n;

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner: P } = await orgWithKeyedPlanner(t, 'idem-file'));
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('registerFile 재전송(I-4 수정: 같은 DEK·같은 암호문 = 같은 파일)', () => {
  it('새 DEK(dataKey)를 실은 같은 본문을 다시 보내면 201, 같은 fileId(500·고아 행 없음)', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(2), 7);
    const body = { purpose: 'claim_attachment', mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey };
    const n0 = await fileRows();
    const r1 = await call('POST', '/files', body);
    const r2 = await call('POST', '/files', body);
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect(r2.json()).toEqual(r1.json());
    expect(await fileRows()).toBe(n0 + 1);
  });

  it('기존 DEK(dataKeyId)로 다시 보내도(Promise.all) 같은 fileId, 파일 행은 늘지 않는다', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(3), 7);
    const first = { purpose: 'claim_attachment', mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey };
    const r0 = await call('POST', '/files', first);
    expect(r0.statusCode).toBe(201);
    const again = { ...first, dataKey: undefined, dataKeyId: e.dataKey.id };
    const n0 = await fileRows();
    const [a, b] = await Promise.all([call('POST', '/files', again), call('POST', '/files', again)]);
    expect([a!.statusCode, b!.statusCode]).toEqual([201, 201]);
    expect([a!.json().fileId, b!.json().fileId]).toEqual([r0.json().fileId, r0.json().fileId]);
    expect(await fileRows()).toBe(n0);
  });

  it('같은 암호문을 다른 정보(용도)로 등록하려 하면 409 file_conflict', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(5), 7);
    const body = { purpose: 'claim_attachment', mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey };
    expect((await call('POST', '/files', body)).statusCode).toBe(201);
    const r = await call('POST', '/files', { ...body, dataKey: undefined, dataKeyId: e.dataKey.id, purpose: 'policy_certificate' });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'file_conflict']);
  });

  it('이미 있는 DEK id 로 다른 암호문을 새 DEK 처럼 다시 보내면 500 이 아니라 409 data_key_exists', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(6), 7);
    const body = { purpose: 'claim_attachment', mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey };
    expect((await call('POST', '/files', body)).statusCode).toBe(201);
    const r = await call('POST', '/files', { ...body, sha256Cipher: 'ab'.repeat(32) });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'data_key_exists']);
  });
});

describe('uploadFileContent 재전송', () => {
  it('안전: 같은 본문을 두 번 PUT하면 둘 다 204(같은 키에 같은 바이트 덮어쓰기, 해시 검사)', async () => {
    const e = await encryptFor(t, P.fresh, tenantId, P.userId, new Uint8Array(100).fill(4), 7);
    const id = (await call('POST', '/files', { purpose: 'claim_attachment', mime: 'image/jpeg', sizeBytes: 100, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey })).json().fileId;
    const put = () => call('PUT', `/files/${id}/content`, Buffer.from(e.envelope), { 'content-type': 'application/octet-stream' });
    const rs = await Promise.all([put(), put()]);
    expect(rs.map((r) => r.statusCode)).toEqual([204, 204]);
    const got = await t.app.inject({ method: 'GET', url: `/v1/files/${id}/content`, headers: bearer(P.fresh) });
    expect(Buffer.from(got.rawPayload).equals(Buffer.from(e.envelope))).toBe(true);
  });
});
