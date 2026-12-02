import { createHash } from 'node:crypto';
import {
  decryptField,
  exportDevicePublicKey,
  generateDeviceKeyPair,
  rewrapDek,
  unwrapDek,
  type DeviceKeyPair,
} from '@bozone/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '@bozone/server-core';
import { APPROVER_CHALLENGE_FIELD_TYPE, REVOKE_CHALLENGE_FIELD_TYPE } from '../src/modules/devices/enrollment';
import { b64, bearer, claimsOf, encryptFor, orgWithKeyedPlanner, PW, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// D-053 T1-1(FN-056, N29 A): 두 번째 기기 등록 → 기존 기기 승인(step-up·코드·지문) → 재래핑 → 활성화, 폐기.
// 브라우저 역할은 crypto-core 실키. 서버는 공개키·래핑본만 다루고 6자리 코드는 HMAC만 저장한다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
const MED = '고혈압 약 복용 중';
const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
/** confirm 뒤 단계(재래핑 조회·제출·활성화): 승인 기기 소지 증명 c를 헤더로 다시 낸다(T1-4 M2) */
const callP = (method: 'GET' | 'POST', url: string, token: string, approverProof: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: { ...bearer(token), 'x-approver-proof': approverProof }, payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;

let tenantId: string;
let personalTenantId: string;
let P: KeyedUser;
const customers: { tenantId: string; id: string }[] = [];
/** 첫 등록에서 A가 연 소지 증명 값(뒤 테스트의 재사용 시도에 쓴다) */
let proof: string;

/** 같은 사용자가 새 브라우저에서 로그인(TOTP 사용자라 login/mfa까지) → 조직 선택 */
async function loginNewBrowser(tid: string) {
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'p-en@k.com', password: PW } });
  t.clock.now += 30_000;
  const m = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/login/mfa',
    payload: { mfaToken: l.json().mfaToken, code: totpAt(P.totp, totpStep(t.clock.now)) },
  });
  return (await call('POST', '/me/active-tenant', m.json().accessToken, { tenantId: tid })).json().accessToken as string;
}
/** 기존 기기 A의 새 세션(login/mfa = 최근 MFA, dev = A). access TTL 10분이 지나도 다시 받는다 */
async function approverA() {
  const tok = await loginNewBrowser(tenantId);
  return (await call('POST', `/devices/${P.deviceId}/use`, tok)).json().accessToken as string;
}
/** 같은 세션에서 step-up(최근 MFA) */
async function stepUp(token: string) {
  t.clock.now += 30_000;
  return (await call('POST', '/auth/totp/verify', token, { code: totpAt(P.totp, totpStep(t.clock.now)) })).json().accessToken as string;
}
async function newDevice() {
  const kp = await generateDeviceKeyPair();
  const raw = await exportDevicePublicKey(kp);
  return { kp, publicKey: b64(raw), fp: createHash('sha256').update(raw).digest('hex') };
}
interface Verified {
  enrollmentId: string;
  approverChallenge: { dataKeyId: string; alg: string; enc: string; wrappedDek: string; envelope: string };
}
/** 승인 기기 브라우저 역할: verify 응답의 challenge를 자기 개인키로 연다(crypto-core unwrapDek → decryptField) → confirm의 approverProof */
async function openProof(v: Verified, kp: DeviceKeyPair, deviceId: string) {
  const ch = v.approverChallenge;
  const dek = await unwrapDek(
    { alg: ch.alg, enc: unb64(ch.enc), wrappedDek: unb64(ch.wrappedDek) },
    { deviceKeyId: deviceId, keyPair: kp },
    { tenantId: v.enrollmentId, dataKeyId: ch.dataKeyId },
  );
  return b64(await decryptField(dek, { tenantId: v.enrollmentId, fieldTypeId: APPROVER_CHALLENGE_FIELD_TYPE }, unb64(ch.envelope)));
}
/** active 기기 폐기(T1-4 H1): 세션 기기(dev)가 challenge를 자기 개인키로 열어 proof·issuedAt을 만든다 */
async function revokeProof(token: string, kp: DeviceKeyPair, deviceId: string, target: string) {
  const r = (await call('POST', `/devices/${target}/revoke/challenge`, token)).json();
  const ch = r.challenge;
  const dek = await unwrapDek({ alg: ch.alg, enc: unb64(ch.enc), wrappedDek: unb64(ch.wrappedDek) }, { deviceKeyId: deviceId, keyPair: kp }, { tenantId: target, dataKeyId: ch.dataKeyId });
  const c = await decryptField(dek, { tenantId: target, fieldTypeId: REVOKE_CHALLENGE_FIELD_TYPE }, unb64(ch.envelope));
  return { proof: b64(c), issuedAt: r.issuedAt as number };
}
const enrollBody = (publicKey: string) => ({ publicKey, alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser', label: '새 노트북' });

/** 승인 기기(token·kp·deviceId)가 등록을 끝까지: 코드 → 지문 → 재래핑 → 활성화 */
async function approveAll(token: string, kp: DeviceKeyPair, deviceId: string, enr: { code: string; fingerprint: string }) {
  const v = await call('POST', '/devices/enrollments/verify', token, { code: enr.code });
  expect(v.statusCode).toBe(200);
  const id = v.json().enrollmentId as string;
  const approverProof = await openProof(v.json(), kp, deviceId);
  expect((await call('POST', `/devices/enrollments/${id}/confirm`, token, { fingerprint: enr.fingerprint, approverProof })).statusCode).toBe(200);
  await rewrapAll(token, kp, deviceId, id, approverProof);
  return callP('POST', `/devices/enrollments/${id}/activate`, token, approverProof);
}
async function rewrapAll(token: string, kp: DeviceKeyPair, deviceId: string, id: string, approverProof: string) {
  const page = (await callP('GET', `/devices/enrollments/${id}/rewrap`, token, approverProof)).json();
  const wraps = [];
  for (const it of page.items) {
    const w = it.approverWrap;
    const nw = await rewrapDek(
      { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
      { deviceKeyId: deviceId, keyPair: kp },
      { tenantId: it.tenantId, dataKeyId: it.dataKeyId },
      { deviceKeyId: page.newDevice.id, alg: page.newDevice.alg, publicKey: unb64(page.newDevice.publicKey) },
    );
    wraps.push({ dataKeyId: it.dataKeyId, tenantId: it.tenantId, alg: nw.alg, enc: b64(nw.enc), wrappedDek: b64(nw.wrappedDek) });
  }
  if (wraps.length) expect((await callP('POST', `/devices/enrollments/${id}/rewrap`, token, approverProof, { wraps })).statusCode).toBe(200);
}

beforeAll(async () => {
  // 같은 사용자가 여러 '새 브라우저'로 로그인한다 → 계정 축 로그인 한도만 넓힌다(등록 요청 한도는 기본값)
  t = await startTestApp({ rateRules: { loginPerEmail: { max: 1000, windowSec: 900 } } });
  const o = await orgWithKeyedPlanner(t, 'en');
  tenantId = o.tenantId;
  P = o.planner;
  personalTenantId = (await q<{ id: string }>(`select tenant_id id from app.membership where user_id = $1 and tenant_id <> $2`, [P.userId, tenantId]))[0]!.id;
  // 민감 필드: 조직 고객 2명 + 개인 테넌트 고객 1명(DEK 3개, 두 테넌트)
  for (const [tid, n] of [[tenantId, 2], [personalTenantId, 1]] as const) {
    const tok = (await call('POST', '/me/active-tenant', P.fresh, { tenantId: tid })).json().accessToken as string;
    for (let i = 0; i < n; i++) {
      const id = (await call('POST', '/customers', tok, { fields: { name: `고객${i}` } })).json().id as string;
      const x = await encryptFor(t, tok, tid, P.userId, new TextEncoder().encode(MED), ENC_FIELD_TYPE_IDS.medical_note);
      const r = await call('PUT', `/customers/${id}/sensitive`, tok, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) });
      expect(r.statusCode).toBe(200);
      customers.push({ tenantId: tid, id });
    }
  }
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('기기 등록·승인·재래핑 끝-끝(실키)', () => {
  let B: Awaited<ReturnType<typeof newDevice>>;
  let bToken: string;
  let revokeTarget: string;
  let enr: { enrollmentId: string; deviceId: string; code: string; fingerprint: string; expiresAt: string };

  it('새 기기: pending 등록 + 6자리 코드(응답에만, DB에는 HMAC 32바이트), no-store, 감사 device_enroll_request', async () => {
    B = await newDevice();
    bToken = await loginNewBrowser(tenantId);
    expect(claimsOf(bToken).dev).toBeNull();
    const r = await call('POST', '/devices/enrollments', bToken, enrollBody(B.publicKey));
    expect(r.statusCode).toBe(201);
    expect(r.headers['cache-control']).toBe('no-store');
    enr = r.json();
    expect(enr.code).toMatch(/^\d{6}$/);
    expect(enr.fingerprint).toBe(B.fp);
    const row = (await q<{ h: Buffer; status: string }>(`select code_hash h, status from app.device_enrollment where id = $1`, [enr.enrollmentId]))[0]!;
    expect(row.status).toBe('pending');
    expect(row.h).toHaveLength(32);
    expect(Buffer.from(row.h).equals(createHash('sha256').update(enr.code).digest())).toBe(false); // 평문 sha256 아님(L9)
    expect((await q(`select 1 from app.device_key where id = $1 and status = 'pending'`, [enr.deviceId]))).toHaveLength(1);
    const a = await q<{ meta: object }>(`select meta from audit.audit_log where action = 'device_enroll_request' and entity_id = $1`, [enr.deviceId]);
    expect(a).toHaveLength(1);
    expect(JSON.stringify(a[0]!.meta)).not.toContain(enr.code);
  });

  it('승인 문지기: 기기 없는 세션은 device_required, MFA가 오래되면 mfa_required(시도 횟수 소모 없음)', async () => {
    expect((await call('POST', '/devices/enrollments/verify', bToken, { code: enr.code })).json().error.code).toBe('device_required');
    t.clock.now += 6 * 60_000;
    // MFA 클레임이 있는 토큰(P.fresh)이 오래된 경우를 본다(P.token 은 TOTP 등록 전 토큰이라 "MFA 없음"과 구분되지 않는다)
    expect((await call('POST', '/devices/enrollments/verify', P.fresh, { code: enr.code })).json().error.code).toBe('mfa_required');
    expect((await q<{ n: number }>(`select attempts n from app.device_enrollment where id = $1`, [enr.enrollmentId]))[0]!.n).toBe(0);
    P.fresh = await approverA();
  });

  it('M1: 승인 기기 = access 토큰 dev. 본문의 기기 인자는 무시된다', async () => {
    const r = await call('POST', '/devices/enrollments/verify', P.fresh, {
      code: enr.code,
      approverDeviceId: enr.deviceId,
      deviceId: enr.deviceId,
      approverDevice: enr.deviceId,
    });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ enrollmentId: enr.enrollmentId, newDevice: { id: enr.deviceId, fingerprint: B.fp, label: '새 노트북' } });
    const row = (await q<{ approver: string }>(`select approver_device_key_id approver from app.device_enrollment where id = $1`, [enr.enrollmentId]))[0]!;
    expect(row.approver).toBe(P.deviceId);
    expect(
      (await q<{ meta: { outcome: string } }>(`select meta from audit.audit_log where action = 'device_approve' and entity_id = $1`, [enr.deviceId]))[0]!.meta,
    ).toEqual({ outcome: 'code_verified' });
    // 소지 증명 challenge: 승인 기기 A만 열 수 있다(새 기기 키로는 못 연다). 평문은 서버에 저장하지 않는다
    proof = await openProof(r.json(), P.kp, P.deviceId);
    expect(unb64(proof)).toHaveLength(32);
    await expect(openProof(r.json(), B.kp, P.deviceId)).rejects.toMatchObject({ code: 'UNWRAP_FAILED' });
    const hex = Buffer.from(unb64(proof)).toString('hex');
    expect(JSON.stringify(await q(`select * from app.device_enrollment where id = $1`, [enr.enrollmentId]))).not.toContain(hex);
    expect(JSON.stringify(await q(`select meta from audit.audit_log where entity_id = $1`, [enr.deviceId]))).not.toContain(proof);
  });

  it('지문: 다르면 409 fingerprint_mismatch(감사는 별도 트랜잭션으로 남음), 소지 증명 없으면 400, 맞으면 재래핑 시작(rewrapTotal = 세대 DEK 수)', async () => {
    const wrong = createHash('sha256').update('x').digest('hex');
    expect((await call('POST', `/devices/enrollments/${enr.enrollmentId}/confirm`, P.fresh, { fingerprint: wrong, approverProof: proof })).json().error.code).toBe('fingerprint_mismatch');
    const outcomes = (await q<{ o: string }>(`select meta->>'outcome' o from audit.audit_log where action = 'device_approve' and entity_id = $1 order by id`, [enr.deviceId])).map((x) => x.o);
    expect(outcomes).toEqual(['code_verified', 'fingerprint_mismatch']);
    expect((await call('POST', `/devices/enrollments/${enr.enrollmentId}/confirm`, P.fresh, { fingerprint: B.fp })).json().error.code).toBe('validation_failed');
    const r = await call('POST', `/devices/enrollments/${enr.enrollmentId}/confirm`, P.fresh, { fingerprint: B.fp, approverProof: proof, approverDeviceId: enr.deviceId });
    expect(r.json()).toEqual({ enrollmentId: enr.enrollmentId, rewrapTotal: 3 });
  });

  it('재래핑: 누락 목록(이 기기 앞 래핑본, 두 테넌트) → 다른 테넌트로 낸 래핑본 거부 → 누락 있으면 활성화 거부 → 나머지 제출 → 활성화', async () => {
    const page = await callP('GET', `/devices/enrollments/${enr.enrollmentId}/rewrap?limit=2`, P.fresh, proof);
    expect(page.statusCode).toBe(200);
    expect(page.headers['cache-control']).toBe('no-store');
    const p1 = page.json();
    expect(p1.items).toHaveLength(2);
    expect(p1.nextAfter).toBe(p1.items[1].dataKeyId);
    expect(p1.items.every((i: { approverWrap: unknown }) => i.approverWrap !== null)).toBe(true);
    const p2 = (await callP('GET', `/devices/enrollments/${enr.enrollmentId}/rewrap?after=${p1.nextAfter}`, P.fresh, proof)).json();
    const items = [...p1.items, ...p2.items];
    expect(items).toHaveLength(3);
    expect(new Set(items.map((i: { tenantId: string }) => i.tenantId))).toEqual(new Set([tenantId, personalTenantId]));

    const wraps = [];
    for (const it of items) {
      const w = it.approverWrap;
      const nw = await rewrapDek(
        { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
        { deviceKeyId: P.deviceId, keyPair: P.kp },
        { tenantId: it.tenantId, dataKeyId: it.dataKeyId },
        { deviceKeyId: p1.newDevice.id, alg: p1.newDevice.alg, publicKey: unb64(p1.newDevice.publicKey) },
      );
      wraps.push({ dataKeyId: it.dataKeyId, tenantId: it.tenantId, alg: nw.alg, enc: b64(nw.enc), wrappedDek: b64(nw.wrappedDek) });
    }
    // 다른 테넌트로 낸 래핑본(조직 DEK를 개인 테넌트로)은 RLS 제출 정책이 거부 → 409 bad_data_key
    const orgWrap = wraps.find((w) => w.tenantId === tenantId)!;
    const cross = await callP('POST', `/devices/enrollments/${enr.enrollmentId}/rewrap`, P.fresh, proof, { wraps: [{ ...orgWrap, tenantId: personalTenantId }] });
    expect([cross.statusCode, cross.json().error.code]).toEqual([409, 'bad_data_key']);

    // 알 수 없는 DEK: 등록 맥락 문구(L4)
    const unknown = await callP('POST', `/devices/enrollments/${enr.enrollmentId}/rewrap`, P.fresh, proof, { wraps: [{ ...orgWrap, dataKeyId: '0190a0a0-0000-7000-8000-000000000001' }] });
    expect([unknown.statusCode, unknown.json().error.code, unknown.json().error.message]).toEqual([409, 'bad_data_key', '이 기기 등록으로 옮길 수 있는 키가 아닙니다.']);

    const part = await callP('POST', `/devices/enrollments/${enr.enrollmentId}/rewrap`, P.fresh, proof, { wraps: wraps.slice(0, 2) });
    expect(part.json()).toEqual({ enrollmentId: enr.enrollmentId, status: 'rewrapping', rewrapTotal: 3, rewrapDone: 2, skipped: 0 });
    expect((await callP('POST', `/devices/enrollments/${enr.enrollmentId}/activate`, P.fresh, proof)).json().error.code).toBe('rewrap_incomplete');
    // 재개: 이미 낸 것을 다시 내도 건너뛰고, 건너뛴 수를 알린다(L1)
    const rest = await callP('POST', `/devices/enrollments/${enr.enrollmentId}/rewrap`, P.fresh, proof, { wraps });
    expect(rest.json()).toMatchObject({ rewrapDone: 3, skipped: 2 });
    expect((await call('GET', `/devices/enrollments/${enr.enrollmentId}`, bToken)).json()).toEqual({
      enrollmentId: enr.enrollmentId,
      status: 'rewrapping',
      rewrapTotal: 3,
      rewrapDone: 3,
    });
    const act = await callP('POST', `/devices/enrollments/${enr.enrollmentId}/activate`, P.fresh, proof);
    expect(act.json()).toEqual({ deviceId: enr.deviceId });
    const d = (await q<{ status: string; by: string }>(`select status, approved_by_device_id by from app.device_key where id = $1`, [enr.deviceId]))[0]!;
    expect(d).toEqual({ status: 'active', by: P.deviceId });
    expect((await q(`select 1 from audit.audit_log where action = 'device_rewrap_done' and entity_id = $1`, [enr.deviceId]))).toHaveLength(1);
  });

  it('새 기기 B가 기존 민감 필드를 자기 키로 복호화한다(두 테넌트)', async () => {
    let tok = (await call('POST', `/devices/${enr.deviceId}/use`, bToken)).json().accessToken as string;
    expect(claimsOf(tok).dev).toBe(enr.deviceId);
    tok = await stepUp(tok);
    for (const c of customers) {
      const tt = (await call('POST', '/me/active-tenant', tok, { tenantId: c.tenantId })).json().accessToken as string;
      const body = (await call('GET', `/customers/${c.id}/sensitive`, tt)).json();
      const w = body.wraps[0];
      const dek = await unwrapDek(
        { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
        { deviceKeyId: enr.deviceId, keyPair: B.kp },
        { tenantId: c.tenantId, dataKeyId: w.dataKeyId },
      );
      const plain = await decryptField(dek, { tenantId: c.tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, unb64(body.medicalNoteEnc));
      expect(new TextDecoder().decode(plain)).toBe(MED);
    }
    bToken = tok;
  });

  it('M1: 코드를 확인한 기기가 아닌 세션(dev=B)은 본문에 승인 기기를 넣어도 이어서 진행할 수 없다', async () => {
    const C = await newDevice();
    const cToken = await loginNewBrowser(tenantId);
    const e = (await call('POST', '/devices/enrollments', cToken, enrollBody(C.publicKey))).json();
    P.fresh = await approverA();
    expect((await call('POST', '/devices/enrollments/verify', P.fresh, { code: e.code })).statusCode).toBe(200);
    bToken = await stepUp(bToken);
    const r = await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, bToken, { fingerprint: C.fp, approverProof: proof, approverDeviceId: P.deviceId });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'enroll_state']);
    // 정리: 새 요청이 이 등록을 취소한다(다음 테스트)
  });

  it('코드 5회 오입력 → 잠금(423), 이후 대조할 등록 없음(404), pending 기기는 폐기', async () => {
    const C = await newDevice();
    const cToken = await loginNewBrowser(tenantId);
    const e = (await call('POST', '/devices/enrollments', cToken, enrollBody(C.publicKey))).json();
    const wrong = e.code === '000000' ? '000001' : '000000';
    P.fresh = await approverA();
    for (let i = 4; i >= 1; i--) {
      const r = await call('POST', '/devices/enrollments/verify', P.fresh, { code: wrong });
      expect([r.statusCode, r.json().error.code]).toEqual([400, 'enroll_code_invalid']);
      expect(r.json().error.message).toContain(`${i}회`);
    }
    const locked = await call('POST', '/devices/enrollments/verify', P.fresh, { code: wrong });
    expect([locked.statusCode, locked.json().error.code]).toEqual([423, 'enroll_locked']);
    expect((await call('POST', '/devices/enrollments/verify', P.fresh, { code: e.code })).json().error.code).toBe('no_pending_enrollment');
    expect((await q<{ status: string }>(`select status from app.device_key where id = $1`, [e.deviceId]))[0]!.status).toBe('revoked');
    const outcomes = (await q<{ o: string }>(`select meta->>'outcome' o from audit.audit_log where action = 'device_approve' and entity_id = $1 order by id`, [e.deviceId])).map((x) => x.o);
    expect(outcomes).toEqual(['code_mismatch', 'code_mismatch', 'code_mismatch', 'code_mismatch', 'locked']);
  });

  it('활성 상한 3대: 세 번째까지 활성화, 네 번째 요청은 409 device_limit', async () => {
    const C = await newDevice();
    const cToken = await loginNewBrowser(tenantId);
    const e = (await call('POST', '/devices/enrollments', cToken, enrollBody(C.publicKey))).json();
    P.fresh = await approverA();
    expect((await approveAll(P.fresh, P.kp, P.deviceId, e)).json()).toEqual({ deviceId: e.deviceId });
    expect((await q<{ n: number }>(`select count(*)::int n from app.device_key where user_id = $1 and status = 'active'`, [P.userId]))[0]!.n).toBe(3);
    const D = await newDevice();
    const r = await call('POST', '/devices/enrollments', await loginNewBrowser(tenantId), enrollBody(D.publicKey));
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'device_limit']);
    // 다음 테스트: C 세션을 기기에 연결해 둔다
    expect((await call('POST', `/devices/${e.deviceId}/use`, cToken)).statusCode).toBe(200);
    revokeTarget = e.deviceId;
  });

  it('폐기: MFA 비신선 거부 → 폐기하면 그 기기 래핑본·세션 제거, 감사 device_revoke(reason)', async () => {
    const stale = await approverA();
    t.clock.now += 6 * 60_000;
    expect((await call('POST', `/devices/${revokeTarget}/revoke`, stale, { reason: 'lost' })).json().error.code).toBe('mfa_required');
    expect((await q<{ n: number }>(`select count(*)::int n from app.data_key_wrap where device_key_id = $1`, [revokeTarget]))[0]!.n).toBe(3);
    P.fresh = await approverA();
    const pop = await revokeProof(P.fresh, P.kp, P.deviceId, revokeTarget); // T1-4 H1: 남는 기기 A의 소지 증명
    // M1: 폐기 트랜잭션이 사용자 단위 advisory 잠금을 쥔 채 기기 행을 바꾸는지(PGlite는 연결 하나라 실제 대기는 실 PG에서만 재현).
    // 슈퍼유저 탐침 트리거가 UPDATE 시점의 pg_locks를 기록한다
    await t.pg.exec(`
      create table public.revoke_lock_probe (held boolean);
      create function public.revoke_lock_probe() returns trigger language plpgsql security definer as $$
      declare h bigint := hashtextextended('bz:device-revoke:' || NEW.user_id::text, 0);
      begin
        insert into public.revoke_lock_probe select exists (select 1 from pg_locks l where l.locktype = 'advisory' and l.granted
          and l.pid = pg_backend_pid() and l.classid::bigint = ((h >> 32) & 4294967295) and l.objid::bigint = (h & 4294967295));
        return NEW;
      end $$;
      create trigger revoke_lock_probe before update of status on app.device_key for each row execute function public.revoke_lock_probe();`);
    const r = await call('POST', `/devices/${revokeTarget}/revoke`, P.fresh, { reason: 'lost', ...pop });
    await t.pg.exec(`drop trigger revoke_lock_probe on app.device_key; drop function public.revoke_lock_probe();`);
    expect(r.json()).toEqual({ deviceId: revokeTarget, status: 'revoked' });
    expect(await q<{ held: boolean }>(`select held from public.revoke_lock_probe`)).toEqual([{ held: true }]);
    expect((await q<{ n: number }>(`select count(*)::int n from app.data_key_wrap where device_key_id = $1`, [revokeTarget]))[0]!.n).toBe(0);
    const s = await q<{ r: string | null }>(`select revoked_at::text r from app.auth_session where device_key_id = $1`, [revokeTarget]);
    expect(s.length).toBeGreaterThan(0);
    expect(s.every((x) => x.r !== null)).toBe(true);
    expect((await q<{ meta: object }>(`select meta from audit.audit_log where action = 'device_revoke' and entity_id = $1`, [revokeTarget]))[0]!.meta).toEqual({ reason: 'lost' });
    expect((await call('POST', `/devices/${revokeTarget}/revoke`, P.fresh, {})).json().error.code).toBe('device_not_found');
  });
});

describe('H1 회귀: 비밀번호+TOTP만 가진 공격자(승인 기기 개인키 없음)', () => {
  it('/devices/{A}/use로 dev=A를 얻어 코드를 대조해도 소지 증명 없이는 confirm 거부 → 등록 취소, 재래핑·활성화 불가', async () => {
    const X = await newDevice();
    const xToken = await loginNewBrowser(tenantId); // 공격자 브라우저: login + login/mfa, 기기 없음
    const e = (await call('POST', '/devices/enrollments', xToken, enrollBody(X.publicKey))).json();
    const asA = (await call('POST', `/devices/${P.deviceId}/use`, xToken)).json().accessToken as string;
    expect(claimsOf(asA).dev).toBe(P.deviceId);
    const v = await call('POST', '/devices/enrollments/verify', asA, { code: e.code });
    expect(v.statusCode).toBe(200);
    // challenge는 A 공개키로 봉인 → 공격자 키로는 못 연다
    await expect(openProof(v.json(), X.kp, P.deviceId)).rejects.toMatchObject({ code: 'UNWRAP_FAILED' });
    // 다른 등록에서 A가 연 값(재사용)도 통하지 않는다 — enrollment_id·code_verified_at에 묶여 있다
    const replay = await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, asA, { fingerprint: X.fp, approverProof: proof });
    expect([replay.statusCode, replay.json().error.code]).toEqual([403, 'approver_proof_invalid']);
    // 실패 = 등록 종료(시도 소모), 새 기기 폐기, 감사 proof_mismatch
    expect((await q<{ status: string }>(`select status from app.device_enrollment where id = $1`, [e.enrollmentId]))[0]!.status).toBe('cancelled');
    expect((await q<{ status: string }>(`select status from app.device_key where id = $1`, [e.deviceId]))[0]!.status).toBe('revoked');
    const outcomes = (await q<{ o: string }>(`select meta->>'outcome' o from audit.audit_log where action = 'device_approve' and entity_id = $1 order by id`, [e.deviceId])).map((x) => x.o);
    expect(outcomes).toEqual(['code_verified', 'proof_mismatch']);
    // 이어서 시도해도 막힌다
    expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, asA, { fingerprint: X.fp, approverProof: b64(new Uint8Array(32)) })).json().error.code).toBe('enroll_state');
    expect((await call('GET', `/devices/enrollments/${e.enrollmentId}/rewrap`, asA)).statusCode).toBe(409);
    const act = await call('POST', `/devices/enrollments/${e.enrollmentId}/activate`, asA);
    expect([act.statusCode, act.json().error.code]).toEqual([409, 'enroll_state']);
    const rk = (await call('GET', `/recipient-keys?ownerUserId=${P.userId}`, P.fresh)).json();
    expect(rk.keys.map((k: { deviceKeyId: string }) => k.deviceKeyId)).not.toContain(e.deviceId);
  });
});

describe('남의 기기·등록, 마지막 기기, 요청 빈도', () => {
  it('다른 사용자는 남의 등록을 볼 수 없고(404) 남의 기기를 폐기할 수 없다(404)', async () => {
    const C = await newDevice();
    const e = (await call('POST', '/devices/enrollments', await loginNewBrowser(tenantId), enrollBody(C.publicKey))).json();
    const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'stranger@k.com', password: PW, name: 's' } });
    const st = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'stranger@k.com', password: PW } })).json().accessToken as string;
    expect(s.statusCode).toBe(201);
    expect((await call('GET', `/devices/enrollments/${e.enrollmentId}`, st)).json().error.code).toBe('not_found');
    expect((await call('POST', `/devices/${e.deviceId}/revoke`, st, {})).json().error.code).toBe('device_not_found');
    expect((await call('POST', `/devices/${P.deviceId}/revoke`, st, {})).json().error.code).toBe('device_not_found');
    // 본인의 pending 기기 폐기(등록 취소): 소지 증명은 필요 없다(최근 MFA는 필요, T1-4 L2 — login/mfa 직후 세션)
    const own = await loginNewBrowser(tenantId);
    expect((await call('POST', `/devices/${e.deviceId}/revoke`, own, {})).json()).toEqual({ deviceId: e.deviceId, status: 'revoked' });
    expect((await q<{ status: string }>(`select status from app.device_enrollment where id = $1`, [e.enrollmentId]))[0]!.status).toBe('cancelled');
  });

  it('N1 형태: 승인 기기 앞 래핑본이 없는 DEK는 approverWrap null(이 기기로 풀 수 없음)로 보고되고 활성화는 막힌다', async () => {
    const o = await orgWithKeyedPlanner(t, 'n1');
    const A = o.planner;
    const cid = (await call('POST', '/customers', A.fresh, { fields: { name: '고객' } })).json().id as string;
    const x = await encryptFor(t, A.fresh, o.tenantId, A.userId, new TextEncoder().encode(MED), ENC_FIELD_TYPE_IDS.medical_note);
    expect((await call('PUT', `/customers/${cid}/sensitive`, A.fresh, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) })).statusCode).toBe(200);
    await t.pg.query(`delete from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [x.dataKey.id, A.deviceId]); // 깨진·빠진 래핑본 흉내(슈퍼유저)
    const C = await newDevice();
    const e = (await call('POST', '/devices/enrollments', A.fresh, enrollBody(C.publicKey))).json();
    const v = await call('POST', '/devices/enrollments/verify', A.fresh, { code: e.code });
    expect(v.statusCode).toBe(200);
    const approverProof = await openProof(v.json(), A.kp, A.deviceId);
    expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, A.fresh, { fingerprint: C.fp, approverProof })).json().rewrapTotal).toBe(1);
    const page = (await callP('GET', `/devices/enrollments/${e.enrollmentId}/rewrap`, A.fresh, approverProof)).json();
    expect(page.items).toEqual([{ dataKeyId: x.dataKey.id, tenantId: o.tenantId, approverWrap: null }]);
    expect((await callP('POST', `/devices/enrollments/${e.enrollmentId}/activate`, A.fresh, approverProof)).json().error.code).toBe('rewrap_incomplete');
  });

  it('마지막 active 기기는 폐기할 수 없다(409 last_device)', async () => {
    const o = await orgWithKeyedPlanner(t, 'solo');
    const r = await call('POST', `/devices/${o.planner.deviceId}/revoke`, o.planner.fresh, {});
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'last_device']);
  });

  it('키 없는 사용자의 등록 요청은 409 no_active_keys(5xx 아님), 요청 남발은 사용자당 시간 10회 후 429', async () => {
    await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'nokey@k.com', password: PW, name: 'n' } });
    const tok = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'nokey@k.com', password: PW } })).json().accessToken as string;
    const { publicKey } = await newDevice();
    for (let i = 0; i < 10; i++) {
      const r = await call('POST', '/devices/enrollments', tok, enrollBody(publicKey));
      expect([r.statusCode, r.json().error.code]).toEqual([409, 'no_active_keys']);
    }
    const r = await call('POST', '/devices/enrollments', tok, enrollBody(publicKey));
    expect([r.statusCode, r.json().error.code]).toEqual([429, 'rate_limited']);
    expect(r.headers['retry-after']).toBeDefined();
  });
});
