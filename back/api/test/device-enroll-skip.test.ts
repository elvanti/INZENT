import { createHash, randomBytes } from 'node:crypto';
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
import { totpAt, totpStep } from '../src/auth/totp';
import { APPROVER_CHALLENGE_FIELD_TYPE } from '../src/modules/devices/enrollment';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, PW, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// D-053 T1-4 M3(D-055, 0025): 승인 기기가 열 수 없는 DEK(N1) 건너뛰기 — 실키 끝-끝.
// B 등록 → A 승인 → A 앞 래핑본 1건이 쓰레기(서명 링크 고객 등이 만든 상황) → 건너뛰기 → 활성화 → B가 나머지 필드를 복호화 →
// 건너뛴 필드는 재입력 표시. 게이트(세션 dev·최근 MFA·x-approver-proof)와 다른 기기가 열 수 있을 때의 거부도 본다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let A: KeyedUser;
const MED = ['진료 메모 하나', '진료 메모 둘', '진료 메모 셋'];
const customers: { id: string; dek: string }[] = [];

const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const callP = (method: 'GET' | 'POST', url: string, token: string, proof: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: { ...bearer(token), 'x-approver-proof': proof }, payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;

async function freshA() {
  t.clock.now += 30_000;
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'p-sk@k.com', password: PW } });
  t.clock.now += 30_000;
  const m = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/login/mfa',
    payload: { mfaToken: l.json().mfaToken, code: totpAt(A.totp, totpStep(t.clock.now)) },
  });
  const tok = (await call('POST', '/me/active-tenant', m.json().accessToken, { tenantId })).json().accessToken as string;
  return { noDev: tok, asA: (await call('POST', `/devices/${A.deviceId}/use`, tok)).json().accessToken as string };
}
async function newDevice() {
  const kp = await generateDeviceKeyPair();
  const raw = await exportDevicePublicKey(kp);
  return { kp, publicKey: b64(raw), fp: createHash('sha256').update(raw).digest('hex') };
}
async function openProof(v: { enrollmentId: string; approverChallenge: { dataKeyId: string; alg: string; enc: string; wrappedDek: string; envelope: string } }, kp: DeviceKeyPair, deviceId: string) {
  const ch = v.approverChallenge;
  const dek = await unwrapDek(
    { alg: ch.alg, enc: unb64(ch.enc), wrappedDek: unb64(ch.wrappedDek) },
    { deviceKeyId: deviceId, keyPair: kp },
    { tenantId: v.enrollmentId, dataKeyId: ch.dataKeyId },
  );
  return b64(await decryptField(dek, { tenantId: v.enrollmentId, fieldTypeId: APPROVER_CHALLENGE_FIELD_TYPE }, unb64(ch.envelope)));
}
/** 새 기기 요청 → A가 코드 대조·증명·지문 확인(rewrapping) */
async function enrollAndConfirm(token: string) {
  const N = await newDevice();
  const e = (await call('POST', '/devices/enrollments', token, { publicKey: N.publicKey, alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' })).json();
  const v = await call('POST', '/devices/enrollments/verify', token, { code: e.code });
  expect(v.statusCode).toBe(200);
  const proof = await openProof(v.json(), A.kp, A.deviceId);
  expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, token, { fingerprint: N.fp, approverProof: proof })).statusCode).toBe(200);
  return { id: e.enrollmentId as string, deviceId: e.deviceId as string, kp: N.kp, proof };
}
/** A가 목록을 받아 풀 수 있는 것은 재래핑·제출하고, 풀지 못한 DEK id를 돌려준다 */
async function rewrapWhatOpens(token: string, enr: { id: string; proof: string }) {
  const page = (await callP('GET', `/devices/enrollments/${enr.id}/rewrap`, token, enr.proof)).json();
  const wraps = [];
  const bad: string[] = [];
  for (const it of page.items) {
    const w = it.approverWrap;
    try {
      const nw = await rewrapDek(
        { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
        { deviceKeyId: A.deviceId, keyPair: A.kp },
        { tenantId: it.tenantId, dataKeyId: it.dataKeyId },
        { deviceKeyId: page.newDevice.id, alg: page.newDevice.alg, publicKey: unb64(page.newDevice.publicKey) },
      );
      wraps.push({ dataKeyId: it.dataKeyId, tenantId: it.tenantId, alg: nw.alg, enc: b64(nw.enc), wrappedDek: b64(nw.wrappedDek) });
    } catch (e) {
      expect((e as { code?: string }).code).toBe('UNWRAP_FAILED');
      bad.push(it.dataKeyId);
    }
  }
  if (wraps.length) expect((await callP('POST', `/devices/enrollments/${enr.id}/rewrap`, token, enr.proof, { wraps })).statusCode).toBe(200);
  return bad;
}
/** A 앞 래핑본을 같은 길이의 쓰레기로(슈퍼유저 — sigreq_submit이 검증 없이 넣는 고객 래핑본 흉내) */
const garbageForA = (dek: string) =>
  t.pg.query(`update app.data_key_wrap set wrapped_dek = $3 where data_key_id = $1 and device_key_id = $2`, [
    dek,
    A.deviceId,
    randomBytes(48),
  ]);
async function addCustomer(token: string, med: string) {
  const id = (await call('POST', '/customers', token, { fields: { name: '고객' } })).json().id as string;
  const x = await encryptFor(t, token, tenantId, A.userId, new TextEncoder().encode(med), ENC_FIELD_TYPE_IDS.medical_note);
  expect((await call('PUT', `/customers/${id}/sensitive`, token, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) })).statusCode).toBe(200);
  customers.push({ id, dek: x.dataKey.id });
}

beforeAll(async () => {
  t = await startTestApp({ rateRules: { loginPerEmail: { max: 1000, windowSec: 900 } } });
  const o = await orgWithKeyedPlanner(t, 'sk');
  tenantId = o.tenantId;
  A = o.planner;
  await addCustomer(A.fresh, MED[0]!);
  await addCustomer(A.fresh, MED[1]!);
  await garbageForA(customers[1]!.dek);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('skipUnrecoverableDataKey(실키)', () => {
  let B: Awaited<ReturnType<typeof enrollAndConfirm>>;
  let tok: string;

  it('게이트: 세션 기기 없음 403 device_required, 증명 없음·틀림·다른 등록의 증명 403 approver_proof_required, 오래된 MFA 403 mfa_required', async () => {
    const s0 = await freshA();
    const old = await enrollAndConfirm(s0.asA); // 이 등록의 증명은 다음 등록에 재사용할 수 없다(enrollment_id·code_verified_at에 묶임)
    const s = await freshA();
    tok = s.asA;
    B = await enrollAndConfirm(tok); // 새 요청이 old를 취소한다
    const dek = customers[1]!.dek;
    const url = `/devices/enrollments/${B.id}/rewrap/skip`;
    expect((await callP('POST', url, s.noDev, B.proof, { dataKeyId: dek })).json().error.code).toBe('device_required');
    expect((await call('POST', url, tok, { dataKeyId: dek })).json().error.code).toBe('approver_proof_required');
    expect((await callP('POST', url, tok, b64(new Uint8Array(32)), { dataKeyId: dek })).json().error.code).toBe('approver_proof_required');
    const replay = await callP('POST', url, tok, old.proof, { dataKeyId: dek });
    expect([replay.statusCode, replay.json().error.code]).toEqual([403, 'approver_proof_required']);
    expect((await callP('POST', url, tok, B.proof, { dataKeyId: 'nope' })).json().error.code).toBe('validation_failed');
    t.clock.now += 6 * 60_000;
    expect((await callP('POST', url, tok, B.proof, { dataKeyId: dek })).json().error.code).toBe('mfa_required');
    tok = (await freshA()).asA;
    // 아무것도 표식되지 않았다
    expect(await q(`select 1 from app.data_key_unrecoverable`)).toEqual([]);
    expect((await q<{ status: string }>(`select status from app.device_enrollment where id = $1`, [B.id]))[0]!.status).toBe('rewrapping');
  });

  it('A는 쓰레기 래핑본을 풀지 못한다 → 건너뛰기 전 활성화 409 rewrap_incomplete → 건너뛰기 → 활성화', async () => {
    const bad = await rewrapWhatOpens(tok, B);
    expect(bad).toEqual([customers[1]!.dek]);
    expect((await callP('POST', `/devices/enrollments/${B.id}/activate`, tok, B.proof)).json().error.code).toBe('rewrap_incomplete');
    // 남의·없는 DEK는 409 bad_data_key, 이미 재래핑한 DEK는 409 already_rewrapped
    const unknown = await callP('POST', `/devices/enrollments/${B.id}/rewrap/skip`, tok, B.proof, { dataKeyId: '0190a0a0-0000-7000-8000-000000000001' });
    expect([unknown.statusCode, unknown.json().error.code]).toEqual([409, 'bad_data_key']);
    const done = await callP('POST', `/devices/enrollments/${B.id}/rewrap/skip`, tok, B.proof, { dataKeyId: customers[0]!.dek });
    expect([done.statusCode, done.json().error.code]).toEqual([409, 'already_rewrapped']);
    const r = await callP('POST', `/devices/enrollments/${B.id}/rewrap/skip`, tok, B.proof, { dataKeyId: bad[0] });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ enrollmentId: B.id, status: 'rewrapping', rewrapTotal: 2, rewrapDone: 2, reentries: 1 });
    // 재시도 멱등
    expect((await callP('POST', `/devices/enrollments/${B.id}/rewrap/skip`, tok, B.proof, { dataKeyId: bad[0] })).json().reentries).toBe(0);
    expect((await callP('GET', `/devices/enrollments/${B.id}/rewrap`, tok, B.proof)).json().items).toEqual([]);
    expect((await callP('POST', `/devices/enrollments/${B.id}/activate`, tok, B.proof)).json()).toEqual({ deviceId: B.deviceId });
    // 표식은 별도 표에만, 새 기기 앞 래핑본 행은 없다
    expect(await q(`select kind from app.data_key_unrecoverable where data_key_id = $1 order by kind`, [bad[0]])).toEqual([
      { kind: 'approver_unopenable' },
      { kind: 'enroll_skipped' },
    ]);
    expect(await q(`select 1 from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [bad[0], B.deviceId])).toEqual([]);
    const a = await q<{ meta: Record<string, unknown> }>(`select meta from audit.audit_log where action = 'device_rewrap_skip' order by id`);
    expect(a.map((x) => x.meta)).toEqual([
      { outcome: 'skipped', enrollment_id: B.id, data_key_id: bad[0], approver_device_key_id: A.deviceId, reentries: 1 },
    ]);
  });

  it('B가 나머지 필드를 복호화하고, 건너뛴 필드는 래핑본이 없으며 재입력 대상으로 표시돼 있다', async () => {
    let bTok = (await call('POST', `/devices/${B.deviceId}/use`, tok)).json().accessToken as string;
    t.clock.now += 30_000;
    bTok = (await call('POST', '/auth/totp/verify', bTok, { code: totpAt(A.totp, totpStep(t.clock.now)) })).json().accessToken as string;
    const ok = (await call('GET', `/customers/${customers[0]!.id}/sensitive`, bTok)).json();
    const w = ok.wraps[0];
    const dek = await unwrapDek(
      { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
      { deviceKeyId: B.deviceId, keyPair: B.kp },
      { tenantId, dataKeyId: w.dataKeyId },
    );
    const plain = await decryptField(dek, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, unb64(ok.medicalNoteEnc));
    expect(new TextDecoder().decode(plain)).toBe(MED[0]);
    const lost = (await call('GET', `/customers/${customers[1]!.id}/sensitive`, bTok)).json();
    expect(lost.wraps).toEqual([]);
    expect(
      await q(`select entity_type, entity_id::text, field from app.sensitive_reentry where lost_data_key_id = $1 and resolved_at is null`, [customers[1]!.dek]),
    ).toEqual([{ entity_type: 'customer', entity_id: customers[1]!.id, field: 'medical_note_enc' }]);
  });

  it('다른 active 기기(B)가 열 수 있으면 409 other_device_can_open(A의 알림은 남음), 모든 기기가 못 여는 DEK는 다음 등록에서도 건너뛸 수 있다', async () => {
    await addCustomer(tok, MED[2]!); // A·B에 정상 래핑
    const x3 = customers[2]!.dek;
    await garbageForA(x3);
    const D = await enrollAndConfirm(tok);
    const bad = await rewrapWhatOpens(tok, D);
    expect(bad.sort()).toEqual([customers[1]!.dek, x3].sort());
    const r = await callP('POST', `/devices/enrollments/${D.id}/rewrap/skip`, tok, D.proof, { dataKeyId: x3 });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'other_device_can_open']);
    expect(await q(`select device_key_id::text d, kind from app.data_key_unrecoverable where data_key_id = $1`, [x3])).toEqual([
      { d: A.deviceId, kind: 'approver_unopenable' },
    ]);
    expect(await q(`select 1 from app.sensitive_reentry where lost_data_key_id = $1`, [x3])).toEqual([]);
    // B에는 표식만 있고 래핑본이 없다(아무 기기도 못 여는 DEK) → 건너뛸 수 있다
    const r2 = await callP('POST', `/devices/enrollments/${D.id}/rewrap/skip`, tok, D.proof, { dataKeyId: customers[1]!.dek });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().reentries).toBe(0); // 이미 열린 재입력 표시가 있다
    expect((await callP('POST', `/devices/enrollments/${D.id}/activate`, tok, D.proof)).json().error.code).toBe('rewrap_incomplete');
    const outcomes = (await q<{ o: string }>(`select meta->>'outcome' o from audit.audit_log where action = 'device_rewrap_skip' order by id`)).map((x) => x.o);
    expect(outcomes).toEqual(['skipped', 'other_device', 'skipped']);
  });
});
