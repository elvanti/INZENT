import {
  createDataKey,
  decryptField,
  encryptField,
  exportDevicePublicKey,
  generateDeviceKeyPair,
  unwrapDek,
  uuidV7,
  wrapDek,
  type DeviceKeyPair,
} from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '@inzent/server-core';
import { bearer, claimsOf, mailToken, PW, startTestApp, type TestApp } from './support';

// TASK-046(민감 필드 쓰기)·TASK-033(민감 읽기 문지기 일부) 끝-끝: 브라우저 역할(crypto-core)이 암호화·래핑하고,
// 서버는 봉투 헤더 검사·저장만, 읽기는 기기(dev)+최근 MFA로 요청 기기 래핑본만 받는다. 평문은 서버·DB에 없다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
const RRN = '900101-1234567';
const MEMO = '가짜 진료 메모: 고혈압 약 복용';
const enc = new TextEncoder();
const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
function b32decode(s: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let v = 0;
  const out: number[] = [];
  for (const ch of s) {
    v = (v << 5) | A.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((v >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

let tenantId: string;
let ownerToken: string;
let P: { userId: string; token: string; fresh: string; kp: DeviceKeyPair; deviceId: string; totp: Buffer };
let customerId: string;
/** 첫 쓰기의 DEK. 옛 브라우저가 만든 진료 메모·계좌 암호문(0054 전)을 흉내 낼 때 쓴다 */
let legacyDek: Awaited<ReturnType<typeof encryptForOwner>>['dek'];

beforeAll(async () => {
  t = await startTestApp();
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'o@s.com', password: PW, name: 'o' } });
  tenantId = s.json().tenantId;
  const ol = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'o@s.com', password: PW } });
  ownerToken = (await call('POST', '/me/active-tenant', ol.json().accessToken, { tenantId })).json().accessToken;
  await call('POST', '/tenant/invitations', ownerToken, { email: 'p@s.com', role: 'planner' });
  const inv = mailToken(t.mails.at(-1)!);
  const ps = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'p@s.com', password: PW, name: 'p' } });
  let tok = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'p@s.com', password: PW } })).json().accessToken;
  await call('POST', '/auth/invitations/accept', tok, { token: inv });
  tok = (await call('POST', '/me/active-tenant', tok, { tenantId })).json().accessToken;
  // 브라우저: 기기 키쌍(non-extractable) → 첫 기기 등록
  const kp = await generateDeviceKeyPair();
  const reg = await call('POST', '/devices/first', tok, { publicKey: b64(await exportDevicePublicKey(kp)), alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' });
  tok = reg.json().accessToken;
  // TOTP 등록 → step-up으로 mfa_at 신선한 토큰
  const setup = await call('POST', '/auth/totp/setup', tok);
  const totp = b32decode(setup.json().secret);
  await call('POST', '/auth/totp/confirm', tok, { code: totpAt(totp, totpStep(t.clock.now)) });
  t.clock.now += 30_000;
  const fresh = (await call('POST', '/auth/totp/verify', tok, { code: totpAt(totp, totpStep(t.clock.now)) })).json().accessToken;
  P = { userId: ps.json().userId, token: tok, fresh, kp, deviceId: reg.json().deviceId, totp };
  customerId = (await call('POST', '/customers', P.fresh, { fields: { name: '홍길동' } })).json().id;
  await t.pg.query(`insert into app.tenant_feature_flag (tenant_id, key, enabled) values ($1, 'customer_rrn_storage', true)`, [tenantId]);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

/** 브라우저 쓰기: 수신자 키 → 새 DEK → 기기마다 래핑 → 필드 암호화 */
async function encryptForOwner(token: string, owner: string, plaintext: string, fieldTypeId = 1) {
  const rk = (await call('GET', `/recipient-keys?ownerUserId=${owner}`, token)).json();
  const dek = await createDataKey(uuidV7());
  const wraps = [];
  for (const k of rk.keys) {
    const w = await wrapDek(dek, { deviceKeyId: k.deviceKeyId, alg: k.alg, publicKey: unb64(k.publicKey) }, { tenantId });
    wraps.push({ deviceKeyId: k.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
  }
  const env = await encryptField(dek, { tenantId, fieldTypeId }, enc.encode(plaintext));
  return { dek, dataKey: { id: dek.id, generation: rk.generation, wraps }, envelope: b64(env) };
}

describe('민감 필드 끝-끝(브라우저 암호화 → 서버 저장 → 기기 복호화)', () => {
  it('쓰기: 새 DEK·래핑본·암호문을 한 번에, 서버·DB에는 평문이 없다', async () => {
    // 0036: 저장 전 rrnStored false(일반 고객 조회로 있음/없음만)
    expect((await call('GET', `/customers/${customerId}`, P.fresh)).json().rrnStored).toBe(false);
    const { dek, dataKey, envelope } = await encryptForOwner(P.fresh, P.userId, RRN);
    legacyDek = dek;
    const r = await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 1, dataKey, rrnEnc: envelope });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ id: customerId, version: 2, hasRrn: true });
    // 0054 전에 옛 브라우저가 같은 DEK 로 저장한 진료 메모 암호문(지금 API 는 메모 암호문을 받지 않는다). 트리거가 version 을 3 으로 올린다
    const memo = await encryptField(dek, { tenantId, fieldTypeId: 4 }, enc.encode(MEMO));
    await t.pg.query(`update app.customer set medical_note_enc = $2::bytea where id = $1`, [customerId, Buffer.from(memo)]);
    expect((await call('GET', `/customers/${customerId}`, P.fresh)).json()).toMatchObject({ medicalNote: null, medicalNoteLegacy: true });
    expect((await call('GET', `/customers/${customerId}`, P.fresh)).json().rrnStored).toBe(true);
    const dump = await t.pg.query<{ x: string }>(`select string_agg(c::text, '') x from app.customer c`);
    expect(dump.rows[0]!.x).not.toContain('1234567');
  });

  it('읽기: 이 기기 앞 래핑본으로 풀어 복호화하면 원문, 감사 sensitive_fetch 기록', async () => {
    const r = await call('GET', `/customers/${customerId}/sensitive`, P.fresh);
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.wraps).toHaveLength(1);
    const w = body.wraps[0];
    const dek = await unwrapDek({ alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) }, { deviceKeyId: P.deviceId, keyPair: P.kp }, { tenantId, dataKeyId: w.dataKeyId });
    const plain = await decryptField(dek, { tenantId, fieldTypeId: 1 }, unb64(body.rrnEnc));
    expect(new TextDecoder().decode(plain)).toBe(RRN);
    expect((await t.pg.query(`select 1 from audit.audit_log where action = 'sensitive_fetch' and entity_id = $1`, [customerId])).rows).toHaveLength(1);
  });

  it('문지기: MFA가 5분 지나도 로그인 때 2단계 인증을 했으면 주민번호·진료 메모를 싣는다(2026-12-15), 기기 없는 세션은 403 device_required', async () => {
    t.clock.now += 6 * 60_000;
    const stale = (await call('POST', `/devices/${P.deviceId}/use`, P.fresh)).json().accessToken; // 같은 mfa_at, 시간만 지남
    // 2026-12-15 사용자 결정: 청구서 PDF 만들 때마다 재인증을 묻지 않는다 → 주민번호도 세션 MFA면 된다
    const r = await call('GET', `/customers/${customerId}/sensitive`, stale);
    expect(r.statusCode).toBe(200);
    const open = async (fieldTypeId: number, enc: string) => {
      for (const w of r.json().wraps) {
        const dek = await unwrapDek({ alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) }, { deviceKeyId: P.deviceId, keyPair: P.kp }, { tenantId, dataKeyId: w.dataKeyId });
        try {
          return new TextDecoder().decode(await decryptField(dek, { tenantId, fieldTypeId }, unb64(enc)));
        } catch {
          /* 다른 래핑본 */
        }
      }
      throw new Error('풀리지 않음');
    };
    expect(await open(1, r.json().rrnEnc)).toBe(RRN);
    expect(await open(4, r.json().medicalNoteEnc)).toBe(MEMO);
    expect((await call('GET', `/customers/${customerId}/sensitive`, ownerToken)).json().error.code).toBe('device_required');
    t.clock.now += 30_000;
    P.fresh = (await call('POST', '/auth/totp/verify', stale, { code: totpAt(P.totp, totpStep(t.clock.now)) })).json().accessToken;
    expect(claimsOf(P.fresh).dev).toBe(P.deviceId);
  });

  it('봉투 검사: 항목 종류가 다르거나 다른 키로 만든 암호문은 400', async () => {
    const wrongType = await encryptForOwner(P.fresh, P.userId, RRN, 4);
    expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 2, dataKey: wrongType.dataKey, rrnEnc: wrongType.envelope })).json().error.code).toBe('bad_envelope');
    const a = await encryptForOwner(P.fresh, P.userId, RRN);
    const b = await encryptForOwner(P.fresh, P.userId, RRN);
    expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 2, dataKey: a.dataKey, rrnEnc: b.envelope })).json().error.code).toBe('bad_envelope');
    expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 2, rrnEnc: 'AAAA' })).json().error.code).toBe('bad_envelope');
  });

  it('DB 규칙: 주민번호 저장 플래그(N1)가 꺼지면 400, 남의 기기로 래핑하면 409', async () => {
    await t.pg.query(`update app.tenant_feature_flag set enabled = false where tenant_id = $1 and key = 'customer_rrn_storage'`, [tenantId]);
    const x = await encryptForOwner(P.fresh, P.userId, RRN);
    expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 3, dataKey: x.dataKey, rrnEnc: x.envelope })).json().error.code).toBe('rrn_storage_disabled');
    await t.pg.query(`update app.tenant_feature_flag set enabled = true where tenant_id = $1 and key = 'customer_rrn_storage'`, [tenantId]);
    // owner의 기기를 만들어 그 기기로 래핑한 DEK를 planner 고객에 쓰려 하면 거부(DEK 소유자 = 고객 담당 planner)
    const okp = await generateDeviceKeyPair();
    const ot = (await call('POST', '/devices/first', ownerToken, { publicKey: b64(await exportDevicePublicKey(okp)), alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' })).json().accessToken;
    const foreign = await encryptForOwner(ot, (claimsOf(ot).sub as string), RRN);
    expect((await call('PUT', `/customers/${customerId}/sensitive`, P.fresh, { version: 3, dataKey: foreign.dataKey, rrnEnc: foreign.envelope })).statusCode).toBe(409);
  });

  it('owner는 기기·최근 MFA가 있어도 담당이 아닌 고객 암호문을 받지 못한다(bz_crypto 소유자 전용 → 404)', async () => {
    let ot = ownerToken;
    const dev = (await t.pg.query<{ id: string }>(`select d.id from app.device_key d join app.membership m on m.user_id = d.user_id
                                                     where m.tenant_id = $1 and m.role = 'owner'`, [tenantId])).rows[0]!.id;
    ot = (await call('POST', `/devices/${dev}/use`, ot)).json().accessToken;
    const setup = await call('POST', '/auth/totp/setup', ot);
    const secret = b32decode(setup.json().secret);
    await call('POST', '/auth/totp/confirm', ot, { code: totpAt(secret, totpStep(t.clock.now)) });
    t.clock.now += 30_000;
    const fresh = (await call('POST', '/auth/totp/verify', ot, { code: totpAt(secret, totpStep(t.clock.now)) })).json().accessToken;
    expect(claimsOf(fresh)).toMatchObject({ dev });
    expect((await call('GET', `/customers/${customerId}/sensitive`, fresh)).statusCode).toBe(404);
  });

  it('진료 메모 평문 저장(0054): 옛 암호문은 같은 UPDATE 로 비우고, 빈 값은 지움', async () => {
    const cur = (await call('GET', `/customers/${customerId}`, P.fresh)).json();
    expect(cur.medicalNoteLegacy).toBe(true);
    // assistant·owner 열람 전용 역할이 아니라 담당 설계사가 쓴다. 옛 버전으로 쓰면 409
    expect((await call('PUT', `/customers/${customerId}/medical-note`, P.fresh, { version: cur.version - 1, medicalNote: MEMO })).statusCode).toBe(409);
    const r = await call('PUT', `/customers/${customerId}/medical-note`, P.fresh, { version: cur.version, medicalNote: MEMO });
    expect(r.statusCode, r.body).toBe(200);
    expect(r.json()).toMatchObject({ medicalNote: MEMO, medicalNoteLegacy: false, version: cur.version + 1 });
    const row = (await t.pg.query(`select medical_note, medical_note_enc is null as gone from app.customer where id = $1`, [customerId])).rows[0];
    expect(row).toEqual({ medical_note: MEMO, gone: true });
    expect((await call('GET', `/customers/${customerId}/sensitive`, P.fresh)).json().medicalNoteEnc).toBeNull();
    const cleared = await call('PUT', `/customers/${customerId}/medical-note`, P.fresh, { version: cur.version + 1, medicalNote: '  ' });
    expect(cleared.json()).toMatchObject({ medicalNote: null, medicalNoteLegacy: false });
  });
});

// 고객 계좌: 계좌번호·예금주도 평문(0054, 2026-12-10). 옛 행은 봉투(bank_account = 2)만 있고, 브라우저가 풀어 PUT 으로 옮긴다
describe('고객 계좌 저장·읽기·삭제', () => {
  const ACC = { number: '110-123-456789', holderName: '홍길동' };
  it('추가(평문) → 목록에 그대로 → 수정 → 삭제', async () => {
    const r = await call('POST', `/customers/${customerId}/accounts`, P.fresh, { bankName: '신한', label: '급여', ...ACC });
    expect(r.statusCode, r.body).toBe(201);
    const accountId = r.json().id as string;
    const list = (await call('GET', `/customers/${customerId}/accounts`, P.fresh)).json();
    expect(list.items).toEqual([expect.objectContaining({ id: accountId, bankName: '신한', label: '급여', ...ACC, encrypted: false })]);
    // 재인증·기기 없이도 보인다(owner 토큰은 이 고객을 읽을 수 있는 열람 역할)
    const put = await call('PUT', `/customers/${customerId}/accounts/${accountId}`, P.fresh, { version: r.json().version, number: '220-11-2222', holderName: '김철수' });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({ number: '220-11-2222', holderName: '김철수', encrypted: false });
    expect((await call('PUT', `/customers/${customerId}/accounts/${accountId}`, P.fresh, { version:put.json().version, number: '--', holderName: '김' })).statusCode).toBe(400);
    expect((await t.app.inject({ method: 'DELETE', url: `/v1/customers/${customerId}/accounts/${accountId}`, headers: bearer(P.fresh) })).statusCode).toBe(204);
    expect((await call('GET', `/customers/${customerId}/accounts`, P.fresh)).json().items).toEqual([]);
  });

  it('옛 암호문 계좌: 목록은 encrypted(번호 없음) → 기기로 풀어 PUT 하면 평문으로 옮기고 암호문을 비운다', async () => {
    const env = await encryptField(legacyDek, { tenantId, fieldTypeId: 2 }, enc.encode(JSON.stringify(ACC)));
    const id = (
      await t.pg.query<{ id: string }>(
        `insert into app.customer_bank_account (tenant_id, customer_id, bank_code, account_enc) values ($1, $2, '국민', $3::bytea) returning id`,
        [tenantId, customerId, Buffer.from(env)],
      )
    ).rows[0]!.id;
    const list = (await call('GET', `/customers/${customerId}/accounts`, P.fresh)).json();
    expect(list.items).toEqual([expect.objectContaining({ id, bankName: '국민', number: null, holderName: null, encrypted: true })]);
    const s = (await call('GET', `/customers/${customerId}/accounts/${id}/sensitive`, P.fresh)).json();
    const w = s.wraps[0];
    const dek = await unwrapDek({ alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) }, { deviceKeyId: P.deviceId, keyPair: P.kp }, { tenantId, dataKeyId: w.dataKeyId });
    const plain = JSON.parse(new TextDecoder().decode(await decryptField(dek, { tenantId, fieldTypeId: 2 }, unb64(s.accountEnc))));
    expect(plain).toEqual(ACC);
    const put = await call('PUT', `/customers/${customerId}/accounts/${id}`, P.fresh, { ...plain, version: list.items[0].version });
    expect(put.statusCode, put.body).toBe(200);
    expect(put.json()).toMatchObject({ ...ACC, encrypted: false, version: 2 });
    const url = `/customers/${customerId}/accounts/${id}`;
    const direct = { number: '000-0000-0001', holderName: '수정예금주' };
    expect((await call('PUT', url, P.fresh, { ...direct, version: 2 })).statusCode).toBe(200);
    const late = await call('PUT', url, P.fresh, { ...plain, version: list.items[0].version });
    expect(late.statusCode).toBe(409);
    expect(late.json().error.code).toBe('version_conflict');
    expect((await call('GET', `/customers/${customerId}/accounts`, P.fresh)).json().items[0]).toMatchObject({
      ...direct,
      version: 3,
    });
    const row = (await t.pg.query(`select account_enc is null as gone, account_number from app.customer_bank_account where id = $1`, [id])).rows[0];
    expect(row).toEqual({ gone: true, account_number: direct.number });
    expect((await call('GET', `/customers/${customerId}/accounts/${id}/sensitive`, P.fresh)).statusCode).toBe(404);
    await t.app.inject({ method: 'DELETE', url: `/v1/customers/${customerId}/accounts/${id}`, headers: bearer(P.fresh) });
  });

  it('계좌번호 형식이 틀리면 400, 플래그를 끈 조직은 400 account_storage_disabled', async () => {
    expect((await call('POST', `/customers/${customerId}/accounts`, P.fresh, { bankName: '신한', number: 'abc', holderName: '홍' })).statusCode).toBe(400);
    await t.pg.query(`insert into app.tenant_feature_flag (tenant_id, key, enabled) values ($1, 'customer_account_storage', false)`, [tenantId]);
    expect((await call('POST', `/customers/${customerId}/accounts`, P.fresh, { bankName: '신한', ...ACC })).json().error.code).toBe('account_storage_disabled');
  });
});
