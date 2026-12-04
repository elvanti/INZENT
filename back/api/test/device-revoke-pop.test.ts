import { createHash } from 'node:crypto';
import { decryptField, exportDevicePublicKey, generateDeviceKeyPair, rewrapDek, unwrapDek, type DeviceKeyPair } from '@inzent/crypto-core';
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { totpAt, totpStep } from '@inzent/server-core';
import { APPROVER_CHALLENGE_FIELD_TYPE, DEVICE_MAILS, REVOKE_CHALLENGE_FIELD_TYPE } from '../src/modules/devices/enrollment';
import { b64, bearer, claimsOf, encryptFor, orgWithKeyedPlanner, PW, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// D-053 T1-4 반박 검토 수정 회귀: H1(active 기기 폐기 = 남는 다른 기기의 소지 증명 + 세션 생존), L2(pending 폐기 MFA),
// M1(활성화·폐기 알림 메일, 개인정보 없음), M2(confirm 뒤 단계의 c 재제출 + 재봉인 GET). 브라우저 역할은 crypto-core 실키.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let P: KeyedUser;
const EMAIL = 'p-rv@k.com';
const LABEL = '내 태블릿';
/** P의 두 번째 active 기기 S(승인으로 추가) */
const S: { id: string; kp: DeviceKeyPair } = { id: '', kp: undefined as unknown as DeviceKeyPair };
/** P의 세 번째 기기 B(M2 시나리오에서 추가) */
const B: { id: string; kp: DeviceKeyPair } = { id: '', kp: undefined as unknown as DeviceKeyPair };

const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown, headers: Record<string, string> = {}) =>
  t.app.inject({ method, url: `/v1${url}`, headers: { ...bearer(token), ...headers }, payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;
const status = async (id: string) => (await q<{ status: string }>(`select status from app.device_key where id = $1`, [id]))[0]!.status;
const wrapsOf = async (id: string) => (await q<{ n: number }>(`select count(*)::int n from app.data_key_wrap where device_key_id = $1`, [id]))[0]!.n;

/** 같은 사용자의 새 브라우저 로그인(login + login/mfa = 최근 MFA, 기기 없음). 비밀번호+TOTP 탈취자도 이것만으로 된다 */
async function login() {
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: EMAIL, password: PW } });
  t.clock.now += 30_000;
  const m = await t.app.inject({ method: 'POST', url: '/v1/auth/login/mfa', payload: { mfaToken: l.json().mfaToken, code: totpAt(P.totp, totpStep(t.clock.now)) } });
  return m.json().accessToken as string;
}
/** 세션에 기기 id만 붙인다(/use — 개인키 소지 증명 없음) */
const use = async (token: string, deviceId: string) => (await call('POST', `/devices/${deviceId}/use`, token)).json().accessToken as string;
async function stepUp(token: string) {
  t.clock.now += 30_000;
  return (await call('POST', '/auth/totp/verify', token, { code: totpAt(P.totp, totpStep(t.clock.now)) })).json().accessToken as string;
}
interface Sealed {
  dataKeyId: string;
  alg: string;
  enc: string;
  wrappedDek: string;
  envelope: string;
}
/** 봉인된 challenge를 기기 개인키로 연다(scope = 문맥 tenantId 자리, fieldTypeId = 용도) */
async function open(ch: Sealed, kp: DeviceKeyPair, deviceId: string, scope: string, fieldTypeId: number) {
  const dek = await unwrapDek({ alg: ch.alg, enc: unb64(ch.enc), wrappedDek: unb64(ch.wrappedDek) }, { deviceKeyId: deviceId, keyPair: kp }, { tenantId: scope, dataKeyId: ch.dataKeyId });
  return b64(await decryptField(dek, { tenantId: scope, fieldTypeId }, unb64(ch.envelope)));
}
async function revokePop(token: string, kp: DeviceKeyPair, deviceId: string, target: string) {
  const r = await call('POST', `/devices/${target}/revoke/challenge`, token);
  expect(r.statusCode).toBe(200);
  return { proof: await open(r.json().challenge, kp, deviceId, target, REVOKE_CHALLENGE_FIELD_TYPE), issuedAt: r.json().issuedAt as number };
}
async function newKey() {
  const kp = await generateDeviceKeyPair();
  const raw = await exportDevicePublicKey(kp);
  return { kp, publicKey: b64(raw), fp: createHash('sha256').update(raw).digest('hex') };
}
const enrollBody = (publicKey: string) => ({ publicKey, alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser', label: LABEL });
/** 승인 기기(token = dev가 승인 기기인 최근 MFA 세션)의 재래핑 전부 */
async function rewrapAll(token: string, kp: DeviceKeyPair, deviceId: string, id: string, proof: string) {
  const page = (await call('GET', `/devices/enrollments/${id}/rewrap`, token, undefined, { 'x-approver-proof': proof })).json();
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
  return wraps;
}
/** 메일 본문에 개인정보(이메일·이름·기기 이름·기기 id·사용자 id·IP)가 없다 */
function expectNoPersonal(text: string, ids: string[]) {
  for (const x of [EMAIL, LABEL, '127.0.0.1', P.userId, ...ids]) expect(text).not.toContain(x);
  expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
  expect(text).not.toMatch(/@/);
}

beforeAll(async () => {
  t = await startTestApp({ rateRules: { loginPerEmail: { max: 1000, windowSec: 900 } } });
  const o = await orgWithKeyedPlanner(t, 'rv');
  tenantId = o.tenantId;
  P = o.planner;
  // 민감 필드 1개(DEK 1개, A 앞 래핑본)
  const cid = (await call('POST', '/customers', P.fresh, { fields: { name: '고객' } })).json().id as string;
  const x = await encryptFor(t, P.fresh, tenantId, P.userId, new TextEncoder().encode('메모'), ENC_FIELD_TYPE_IDS.medical_note);
  expect((await call('PUT', `/customers/${cid}/sensitive`, P.fresh, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) })).statusCode).toBe(200);
  // S: A가 승인해 추가(정상 경로 — 재래핑에 c를 헤더로 다시 낸다)
  const k = await newKey();
  const e = (await call('POST', '/devices/enrollments', await login(), enrollBody(k.publicKey))).json();
  const a = await use(await login(), P.deviceId);
  const v = (await call('POST', '/devices/enrollments/verify', a, { code: e.code })).json();
  const proof = await open(v.approverChallenge, P.kp, P.deviceId, e.enrollmentId, APPROVER_CHALLENGE_FIELD_TYPE);
  expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, a, { fingerprint: k.fp, approverProof: proof })).statusCode).toBe(200);
  const wraps = await rewrapAll(a, P.kp, P.deviceId, e.enrollmentId, proof);
  expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/rewrap`, a, { wraps }, { 'x-approver-proof': proof })).statusCode).toBe(200);
  expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/activate`, a, undefined, { 'x-approver-proof': proof })).json()).toEqual({ deviceId: e.deviceId });
  S.id = e.deviceId;
  S.kp = k.kp;
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('M1: 활성화 알림 메일 · M2: confirm 뒤 단계의 소지 증명 재제출 · 재봉인 GET', () => {
  it('활성화 커밋 뒤 본인에게 알림 메일 1통(개인정보 없음)', () => {
    const m = t.mails.filter((x) => x.subject === DEVICE_MAILS.activated.subject);
    expect(m).toHaveLength(1);
    expect(m[0]!.to).toBe(EMAIL);
    expect(m[0]!.text).toBe(DEVICE_MAILS.activated.text);
    expectNoPersonal(m[0]!.text, [S.id, P.deviceId]);
  });

  it('S3: 지문 확인을 마친 정상 등록을 /use로 dev=A만 얻은 세션이 선점하려 하면 조회·제출·활성화 모두 403, 정상 A는 재봉인 GET으로 이어 간다', async () => {
    const k = await newKey();
    const e = (await call('POST', '/devices/enrollments', await login(), enrollBody(k.publicKey))).json();
    const a = await use(await login(), P.deviceId);
    const v = (await call('POST', '/devices/enrollments/verify', a, { code: e.code })).json();
    // 재봉인(code_verified): 지문 확인 전에 challenge를 잃어도 같은 c를 다시 받는다(R3·T1-3 L4). 새 기기 정보도 함께
    const rs = await call('GET', `/devices/enrollments/${e.enrollmentId}/challenge`, a);
    expect(rs.statusCode).toBe(200);
    expect(rs.headers['cache-control']).toBe('no-store');
    expect(rs.json()).toMatchObject({ enrollmentId: e.enrollmentId, status: 'code_verified', newDevice: { id: e.deviceId, fingerprint: k.fp, label: LABEL } });
    const c1 = await open(v.approverChallenge, P.kp, P.deviceId, e.enrollmentId, APPROVER_CHALLENGE_FIELD_TYPE);
    const c2 = await open(rs.json().approverChallenge, P.kp, P.deviceId, e.enrollmentId, APPROVER_CHALLENGE_FIELD_TYPE);
    expect(c2).toBe(c1);
    expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, a, { fingerprint: k.fp, approverProof: c2 })).statusCode).toBe(200);

    // 공격자: 비밀번호+TOTP로 로그인 → /use로 dev=A(개인키 없음). 등록 id는 안다고 가정
    const x = await use(await login(), P.deviceId);
    expect(claimsOf(x).dev).toBe(P.deviceId);
    const junk = b64(new Uint8Array(32));
    const H = (p?: string): Record<string, string> => (p ? { 'x-approver-proof': p } : {});
    for (const p of [undefined, junk]) {
      const g = await call('GET', `/devices/enrollments/${e.enrollmentId}/rewrap`, x, undefined, H(p));
      expect([g.statusCode, g.json().error.code]).toEqual([403, 'approver_proof_required']);
    }
    const garbage = await newKey();
    const dk = (await q<{ id: string }>(`select id from app.data_key where owner_user_id = $1`, [P.userId]))[0]!.id;
    const fake = [{ dataKeyId: dk, tenantId, alg: 'hpke-p256-sha256-aes256gcm', enc: garbage.publicKey, wrappedDek: b64(new Uint8Array(48)) }];
    for (const p of [undefined, junk]) {
      const s = await call('POST', `/devices/enrollments/${e.enrollmentId}/rewrap`, x, { wraps: fake }, H(p));
      expect([s.statusCode, s.json().error.code]).toEqual([403, 'approver_proof_required']);
      const act = await call('POST', `/devices/enrollments/${e.enrollmentId}/activate`, x, undefined, H(p));
      expect([act.statusCode, act.json().error.code]).toEqual([403, 'approver_proof_required']);
    }
    expect(await wrapsOf(e.deviceId)).toBe(0);
    // 재봉인 GET은 공격자에게도 나가지만 A 공개키로 봉인돼 열 수 없다
    const xs = (await call('GET', `/devices/enrollments/${e.enrollmentId}/challenge`, x)).json();
    expect(xs.status).toBe('rewrapping');
    await expect(open(xs.approverChallenge, garbage.kp, P.deviceId, e.enrollmentId, APPROVER_CHALLENGE_FIELD_TYPE)).rejects.toMatchObject({ code: 'UNWRAP_FAILED' });
    // 등록은 유지된다(선점 실패가 정상 등록을 끝내지 않음). 정상 A는 재봉인으로 c를 다시 열어 이어 간다
    expect((await call('GET', `/devices/enrollments/${e.enrollmentId}`, a)).json().status).toBe('rewrapping');
    const c3 = await open((await call('GET', `/devices/enrollments/${e.enrollmentId}/challenge`, a)).json().approverChallenge, P.kp, P.deviceId, e.enrollmentId, APPROVER_CHALLENGE_FIELD_TYPE);
    expect(c3).toBe(c1);
    const wraps = await rewrapAll(a, P.kp, P.deviceId, e.enrollmentId, c3);
    expect(wraps).toHaveLength(1);
    expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/rewrap`, a, { wraps }, H(c3))).json()).toMatchObject({ rewrapDone: 1, skipped: 0 });
    const before = t.mails.length;
    expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/activate`, a, undefined, H(c3))).json()).toEqual({ deviceId: e.deviceId });
    expect(t.mails.slice(before).map((m) => [m.to, m.subject])).toEqual([[EMAIL, DEVICE_MAILS.activated.subject]]);
    B.id = e.deviceId;
    B.kp = k.kp;
  });

  it('재봉인 GET: 승인 기기가 아닌 세션은 409 enroll_state, 기기 없는 세션은 403 device_required, 끝난 등록은 409', async () => {
    const id = (await q<{ id: string }>(`select id from app.device_enrollment where new_device_key_id = $1`, [B.id]))[0]!.id;
    expect((await call('GET', `/devices/enrollments/${id}/challenge`, await login())).json().error.code).toBe('device_required');
    expect((await call('GET', `/devices/enrollments/${id}/challenge`, await use(await login(), S.id))).json().error.code).toBe('enroll_state');
    expect((await call('GET', `/devices/enrollments/${id}/challenge`, await use(await login(), P.deviceId))).json().error.code).toBe('enroll_state'); // done
  });
});

describe('H1: active 기기 폐기 = 남는 다른 active 기기의 소지 증명 + 세션 생존', () => {
  it('S1: 비밀번호+TOTP만 가진 세션(기기 없음)은 challenge 403 device_required, 폐기 403 device_proof_required — 기기·래핑본·메일 그대로', async () => {
    const x = await login();
    const mails = t.mails.length;
    expect((await call('POST', `/devices/${P.deviceId}/revoke/challenge`, x)).json().error.code).toBe('device_required');
    const r = await call('POST', `/devices/${P.deviceId}/revoke`, x, { reason: 'lost' });
    expect([r.statusCode, r.json().error.code]).toEqual([403, 'device_proof_required']);
    const junk = await call('POST', `/devices/${P.deviceId}/revoke`, x, { reason: 'lost', proof: b64(new Uint8Array(32)), issuedAt: t.clock.now });
    expect([junk.statusCode, junk.json().error.code]).toEqual([403, 'device_proof_required']);
    expect(await status(P.deviceId)).toBe('active');
    expect(await wrapsOf(P.deviceId)).toBe(1);
    expect(t.mails.length).toBe(mails);
  });

  it('/use 우회: dev=S를 붙여도 S 개인키 없이는 challenge를 못 열고, 추측·다른 세션의 증명·자기 폐기는 모두 거부', async () => {
    const x = await use(await login(), S.id);
    const ch = await call('POST', `/devices/${P.deviceId}/revoke/challenge`, x);
    expect(ch.statusCode).toBe(200);
    expect(ch.headers['cache-control']).toBe('no-store');
    expect(ch.json().expiresAt).toBe(new Date(ch.json().issuedAt + 5 * 60_000).toISOString());
    const attacker = await newKey();
    await expect(open(ch.json().challenge, attacker.kp, S.id, P.deviceId, REVOKE_CHALLENGE_FIELD_TYPE)).rejects.toMatchObject({ code: 'UNWRAP_FAILED' });
    const issuedAt = ch.json().issuedAt as number;
    const noProof = await call('POST', `/devices/${P.deviceId}/revoke`, x, { reason: 'lost' });
    expect([noProof.statusCode, noProof.json().error.code]).toEqual([403, 'device_proof_required']);
    const guess = await call('POST', `/devices/${P.deviceId}/revoke`, x, { reason: 'lost', proof: b64(new Uint8Array(32)), issuedAt });
    expect([guess.statusCode, guess.json().error.code]).toEqual([403, 'device_proof_invalid']);
    // 정상 S 세션이 연 증명을 다른 세션(공격자)에 쓰면 sid가 달라 거부
    const legit = await use(await login(), S.id);
    const pop = await revokePop(legit, S.kp, S.id, P.deviceId);
    const replay = await call('POST', `/devices/${P.deviceId}/revoke`, x, { reason: 'lost', ...pop });
    expect([replay.statusCode, replay.json().error.code]).toEqual([403, 'device_proof_invalid']);
    // 다른 대상(B)에 쓰면 거부, issuedAt을 바꾸면 거부
    expect((await call('POST', `/devices/${B.id}/revoke`, legit, { reason: 'lost', ...pop })).json().error.code).toBe('device_proof_invalid');
    expect((await call('POST', `/devices/${P.deviceId}/revoke`, legit, { reason: 'lost', proof: pop.proof, issuedAt: pop.issuedAt - 1 })).json().error.code).toBe('device_proof_invalid'); // 유효 시간 안(과거)으로 바꿔 결합 검사만 걸리게
    // 자기 폐기: dev = 대상은 challenge·폐기 모두 409 self_revoke
    const selfS = await call('POST', `/devices/${S.id}/revoke/challenge`, legit);
    expect([selfS.statusCode, selfS.json().error.code]).toEqual([409, 'self_revoke']);
    const selfR = await call('POST', `/devices/${S.id}/revoke`, legit, { reason: 'lost', ...pop });
    expect([selfR.statusCode, selfR.json().error.code]).toEqual([409, 'self_revoke']);
    for (const id of [P.deviceId, S.id, B.id]) expect(await status(id)).toBe('active');
  });

  it('만료: 발급 5분이 지난 증명은 거부(최근 MFA가 있어도)', async () => {
    let s = await use(await login(), S.id);
    const pop = await revokePop(s, S.kp, S.id, P.deviceId);
    t.clock.now += 4 * 60_000;
    s = await stepUp(s);
    t.clock.now += 60_000;
    const r = await call('POST', `/devices/${P.deviceId}/revoke`, s, { reason: 'lost', ...pop });
    expect([r.statusCode, r.json().error.code]).toEqual([403, 'device_proof_invalid']);
    expect(await status(P.deviceId)).toBe('active');
  });

  it('S1b: 증명이 맞아도 세션이 폐기됐으면(무상태 access만 남음) 401 — 기기 그대로', async () => {
    const s = await use(await login(), S.id);
    const pop = await revokePop(s, S.kp, S.id, P.deviceId);
    await t.pg.query(`update app.auth_session set revoked_at = now() where id = $1`, [claimsOf(s).sid]); // 비밀번호 재설정 등으로 전 세션 폐기
    const r = await call('POST', `/devices/${P.deviceId}/revoke`, s, { reason: 'lost', ...pop });
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'unauthorized']);
    expect(await status(P.deviceId)).toBe('active');
  });

  it('L2: pending 기기 폐기(등록 취소)도 최근 MFA 필요, 소지 증명은 불필요, 메일 없음', async () => {
    const k = await newKey();
    let s = await login();
    // 상한 3대(A·S·B)라 새 요청은 막힌다 → B를 정상 폐기한 뒤 pending을 만든다(정상 폐기 경로도 함께 확인)
    const fromA = await use(await login(), P.deviceId);
    const pop = await revokePop(fromA, P.kp, P.deviceId, B.id);
    const mails = t.mails.length;
    expect((await call('POST', `/devices/${B.id}/revoke`, fromA, { reason: 'user_revoked', ...pop })).json()).toEqual({ deviceId: B.id, status: 'revoked' });
    expect(t.mails.slice(mails).map((m) => m.subject)).toEqual([DEVICE_MAILS.revoked.subject]);
    const e = (await call('POST', '/devices/enrollments', s, enrollBody(k.publicKey))).json();
    t.clock.now += 6 * 60_000;
    expect((await call('POST', `/devices/${e.deviceId}/revoke`, s, {})).json().error.code).toBe('mfa_required');
    expect(await status(e.deviceId)).toBe('pending');
    s = await stepUp(s);
    const before = t.mails.length;
    expect((await call('POST', `/devices/${e.deviceId}/revoke`, s, {})).json()).toEqual({ deviceId: e.deviceId, status: 'revoked' });
    expect(t.mails.length).toBe(before);
  });

  it('정상: 남는 기기 S에서 증명해 A를 폐기 → 200, A 래핑본·세션 제거, 감사, 커밋 뒤 알림 메일(개인정보 없음)', async () => {
    const s = await use(await login(), S.id);
    const pop = await revokePop(s, S.kp, S.id, P.deviceId);
    const before = t.mails.length;
    const r = await call('POST', `/devices/${P.deviceId}/revoke`, s, { reason: 'lost', ...pop });
    expect(r.json()).toEqual({ deviceId: P.deviceId, status: 'revoked' });
    expect(await status(P.deviceId)).toBe('revoked');
    expect(await wrapsOf(P.deviceId)).toBe(0);
    expect(await wrapsOf(S.id)).toBe(1);
    expect((await q<{ meta: object }>(`select meta from audit.audit_log where action = 'device_revoke' and entity_id = $1`, [P.deviceId]))[0]!.meta).toEqual({ reason: 'lost' });
    const m = t.mails.slice(before);
    expect(m.map((x) => [x.to, x.subject, x.text])).toEqual([[EMAIL, DEVICE_MAILS.revoked.subject, DEVICE_MAILS.revoked.text]]);
    expectNoPersonal(m[0]!.text, [P.deviceId, S.id, B.id]);
    // 이제 S가 마지막: 남는 기기가 없으니 폐기 불가(분실 선언 경로)
    expect((await call('POST', `/devices/${S.id}/revoke`, s, { reason: 'lost', ...pop })).json().error.code).toBe('last_device');
  });

});
