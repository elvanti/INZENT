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
import { APPROVER_CHALLENGE_FIELD_TYPE, WITNESS_CHALLENGE_FIELD_TYPE } from '../src/modules/devices/enrollment';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, PW, startTestApp, unb64, type KeyedUser, type TestApp } from './support';

// D053-M3a(D-055 범위 재검토 M1, 0026): 교차 쓰레기 래핑본 교착 → 증인 재래핑으로 해소 — 실키 끝-끝.
// A(첫 기기)·C(두 번째 active 기기). k1은 A 정상·C 쓰레기, k2는 C 정상·A 쓰레기(서명 링크 고객·assistant가 기기마다 골라 준 상황, 재검토 X1~X3).
// A에서 승인하면 k2가, C에서 승인하면 k1이 안전망(other_device_can_open)에 막힌다 → A 승인 등록에서 C가 증인으로 k2를 새 기기 B 공개키로
// 재래핑(사람의 지문 대조 + 증인 c) → A 활성화 → B가 k1·k2 모두 복호화. 위조(증인 c 없음·승인 c·다른 등록 c·래핑본 없는 DEK·지문 생략)는 거부.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let A: KeyedUser;
let C: { deviceId: string; kp: DeviceKeyPair };
const MED = ['A만 여는 메모', 'C만 여는 메모', 'C 래핑본이 사라질 메모'];
const customers: { id: string; dek: string }[] = [];

const call = (method: 'GET' | 'POST' | 'PUT', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const callP = (method: 'GET' | 'POST', url: string, token: string, proof: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: { ...bearer(token), 'x-approver-proof': proof }, payload: payload as object | undefined });
const q = async <T>(s: string, p: unknown[] = []) => (await t.pg.query<T>(s, p)).rows;

/** 최근 MFA 세션(dev = deviceId) */
async function session(deviceId: string) {
  t.clock.now += 30_000;
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'p-wr@k.com', password: PW } });
  t.clock.now += 30_000;
  const m = await t.app.inject({
    method: 'POST',
    url: '/v1/auth/login/mfa',
    payload: { mfaToken: l.json().mfaToken, code: totpAt(A.totp, totpStep(t.clock.now)) },
  });
  const tok = (await call('POST', '/me/active-tenant', m.json().accessToken, { tenantId })).json().accessToken as string;
  return (await call('POST', `/devices/${deviceId}/use`, tok)).json().accessToken as string;
}
async function newDevice() {
  const kp = await generateDeviceKeyPair();
  const raw = await exportDevicePublicKey(kp);
  return { kp, publicKey: b64(raw), fp: createHash('sha256').update(raw).digest('hex') };
}
type Sealed = { dataKeyId: string; alg: string; enc: string; wrappedDek: string; envelope: string };
async function openSealed(ch: Sealed, scope: string, fieldTypeId: number, kp: DeviceKeyPair, deviceId: string) {
  const dek = await unwrapDek(
    { alg: ch.alg, enc: unb64(ch.enc), wrappedDek: unb64(ch.wrappedDek) },
    { deviceKeyId: deviceId, keyPair: kp },
    { tenantId: scope, dataKeyId: ch.dataKeyId },
  );
  return b64(await decryptField(dek, { tenantId: scope, fieldTypeId }, unb64(ch.envelope)));
}
/** 새 기기 요청 → 승인 기기가 코드 대조·증명·지문 확인(rewrapping) */
async function enrollAndConfirm(token: string, approver: { deviceId: string; kp: DeviceKeyPair }) {
  const N = await newDevice();
  const e = (await call('POST', '/devices/enrollments', token, { publicKey: N.publicKey, alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' })).json();
  const v = await call('POST', '/devices/enrollments/verify', token, { code: e.code });
  expect(v.statusCode).toBe(200);
  const proof = await openSealed(v.json().approverChallenge, e.enrollmentId, APPROVER_CHALLENGE_FIELD_TYPE, approver.kp, approver.deviceId);
  expect((await call('POST', `/devices/enrollments/${e.enrollmentId}/confirm`, token, { fingerprint: N.fp, approverProof: proof })).statusCode).toBe(200);
  return { id: e.enrollmentId as string, deviceId: e.deviceId as string, kp: N.kp, fp: N.fp, proof };
}
/** 승인 기기가 목록을 받아 풀 수 있는 것은 재래핑·제출하고, 풀지 못한 DEK id를 돌려준다 */
async function rewrapWhatOpens(token: string, enr: { id: string; proof: string }, approver: { deviceId: string; kp: DeviceKeyPair }) {
  const page = (await callP('GET', `/devices/enrollments/${enr.id}/rewrap`, token, enr.proof)).json();
  const wraps = [];
  const bad: string[] = [];
  for (const it of page.items) {
    const w = it.approverWrap;
    try {
      const nw = await rewrapDek(
        { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
        { deviceKeyId: approver.deviceId, keyPair: approver.kp },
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
  return bad.sort();
}
/** 그 기기 앞 래핑본을 같은 길이의 쓰레기로(슈퍼유저 — sigreq_submit이 검증 없이 넣는 고객 래핑본 흉내) */
const garbageFor = (dek: string, deviceId: string) =>
  t.pg.query(`update app.data_key_wrap set wrapped_dek = $3 where data_key_id = $1 and device_key_id = $2`, [dek, deviceId, randomBytes(48)]);
async function addCustomer(token: string, med: string) {
  const id = (await call('POST', '/customers', token, { fields: { name: '고객' } })).json().id as string;
  const x = await encryptFor(t, token, tenantId, A.userId, new TextEncoder().encode(med), ENC_FIELD_TYPE_IDS.medical_note);
  expect((await call('PUT', `/customers/${id}/sensitive`, token, { version: 1, dataKey: x.dataKey, medicalNoteEnc: b64(x.envelope) })).statusCode).toBe(200);
  customers.push({ id, dek: x.dataKey.id });
  return x.dataKey.id;
}
const skipStatus = async (token: string, enr: { id: string; proof: string }, dataKeyId: string) => {
  const r = await callP('POST', `/devices/enrollments/${enr.id}/rewrap/skip`, token, enr.proof, { dataKeyId });
  return r.statusCode === 200 ? 'skipped' : (r.json().error.code as string);
};

beforeAll(async () => {
  t = await startTestApp({ rateRules: { loginPerEmail: { max: 1000, windowSec: 900 } } });
  const o = await orgWithKeyedPlanner(t, 'wr');
  tenantId = o.tenantId;
  A = o.planner;
  // C를 두 번째 active 기기로(DEK가 없을 때라 재래핑할 것이 없다)
  const s = await session(A.deviceId);
  const c = await enrollAndConfirm(s, A);
  expect((await callP('POST', `/devices/enrollments/${c.id}/activate`, s, c.proof)).statusCode).toBe(200);
  C = { deviceId: c.deviceId, kp: c.kp };
  // k1: A 정상·C 쓰레기, k2: C 정상·A 쓰레기, k3: A 쓰레기·C 정상(나중에 C 래핑본을 지운다)
  const k1 = await addCustomer(s, MED[0]!);
  await garbageFor(k1, C.deviceId);
  const k2 = await addCustomer(s, MED[1]!);
  await garbageFor(k2, A.deviceId);
  const k3 = await addCustomer(s, MED[2]!);
  await garbageFor(k3, A.deviceId);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('submitWitnessRewrap(실키, 교차 쓰레기 교착 해소)', () => {
  const k1 = () => customers[0]!.dek;
  const k2 = () => customers[1]!.dek;
  const k3 = () => customers[2]!.dek;
  let B: Awaited<ReturnType<typeof enrollAndConfirm>>;
  let oldWitnessProof: string;
  let asA: string;
  let asC: string;

  it('교착 재현: A에서 승인하면 k2가, C에서 승인하면 k1이 other_device_can_open으로 막힌다', async () => {
    asA = await session(A.deviceId);
    const B0 = await enrollAndConfirm(asA, A);
    expect(await rewrapWhatOpens(asA, B0, A)).toEqual([k2(), k3()].sort());
    expect(await skipStatus(asA, B0, k2())).toBe('other_device_can_open');
    // 이 등록(B0)에서 C가 받은 증인 c — 다음 등록에는 쓸 수 없어야 한다
    asC = await session(C.deviceId);
    const w0 = (await call('GET', '/devices/enrollments/witness', asC)).json();
    expect(w0.enrollmentId).toBe(B0.id);
    oldWitnessProof = await openSealed(w0.challenge, B0.id, WITNESS_CHALLENGE_FIELD_TYPE, C.kp, C.deviceId);

    const B1 = await enrollAndConfirm(asC, C); // C가 승인(B0 취소)
    expect(await rewrapWhatOpens(asC, B1, C)).toEqual([k1()]);
    expect(await skipStatus(asC, B1, k1())).toBe('other_device_can_open');
  });

  it('A 승인 등록(B)에서 C 증인: 응답의 새 기기 공개키 지문 = 새 기기 화면 지문, k2·k3를 연다', async () => {
    asA = await session(A.deviceId);
    B = await enrollAndConfirm(asA, A); // B1 취소
    expect(await rewrapWhatOpens(asA, B, A)).toEqual([k2(), k3()].sort());
    expect(await skipStatus(asA, B, k2())).toBe('other_device_can_open');
    expect(await skipStatus(asA, B, k3())).toBe('other_device_can_open');
    asC = await session(C.deviceId);
    const w = await call('GET', '/devices/enrollments/witness', asC);
    expect(w.statusCode).toBe(200);
    expect(w.headers['cache-control']).toBe('no-store');
    const body = w.json();
    expect(body.enrollmentId).toBe(B.id);
    expect(body.newDevice).toMatchObject({ id: B.deviceId, alg: 'hpke-p256-sha256-aes256gcm', fingerprint: B.fp, platform: 'browser' });
    // 증인 브라우저는 서버 지문을 믿지 않고 공개키로 다시 계산해 사람이 새 기기 화면(B.fp)과 대조한다
    expect(createHash('sha256').update(unb64(body.newDevice.publicKey)).digest('hex')).toBe(B.fp);
    expect(body.items.map((i: { dataKeyId: string }) => i.dataKeyId).sort()).toEqual([k2(), k3()].sort());
  });

  /** C가 증인 목록의 키를 자기 키로 풀어 B 공개키로 재래핑 */
  async function witnessWraps(ids: string[]) {
    const body = (await call('GET', '/devices/enrollments/witness', asC)).json();
    const proof = await openSealed(body.challenge, body.enrollmentId, WITNESS_CHALLENGE_FIELD_TYPE, C.kp, C.deviceId);
    const nd = body.newDevice;
    const wraps = [];
    for (const it of body.items.filter((i: { dataKeyId: string }) => ids.includes(i.dataKeyId))) {
      const nw = await rewrapDek(
        { alg: it.wrap.alg, enc: unb64(it.wrap.enc), wrappedDek: unb64(it.wrap.wrappedDek) },
        { deviceKeyId: C.deviceId, keyPair: C.kp },
        { tenantId: it.tenantId, dataKeyId: it.dataKeyId },
        { deviceKeyId: nd.id, alg: nd.alg, publicKey: unb64(nd.publicKey) },
      );
      wraps.push({ dataKeyId: it.dataKeyId, alg: nw.alg, enc: b64(nw.enc), wrappedDek: b64(nw.wrappedDek) });
    }
    return { proof, wraps };
  }

  it('위조 거부: 증인 c 없음·승인 c·다른 등록 c·승인 기기 세션·지문 생략·틀린 지문·승인 기기가 옮긴 키·증인 래핑본 없는 키·오래된 MFA', async () => {
    const { proof, wraps } = await witnessWraps([k2(), k3()]);
    const k2w = wraps.filter((w) => w.dataKeyId === k2());
    const url = '/devices/enrollments/witness/rewrap';
    const post = (tok: string, body: object) => call('POST', url, tok, body);
    const err = async (tok: string, body: object) => {
      const r = await post(tok, body);
      return [r.statusCode, r.json().error.code];
    };
    const base = { enrollmentId: B.id, fingerprint: B.fp, wraps: k2w };
    expect(await err(asC, base)).toEqual([400, 'validation_failed']);
    expect(await err(asC, { ...base, proof: B.proof })).toEqual([403, 'witness_proof_invalid']);
    expect(await err(asC, { ...base, proof: oldWitnessProof })).toEqual([403, 'witness_proof_invalid']);
    expect(await err(asC, { ...base, proof: b64(new Uint8Array(32)) })).toEqual([403, 'witness_proof_invalid']);
    expect(await err(asA, { ...base, proof })).toEqual([403, 'witness_proof_invalid']); // c는 증인 기기에 묶임
    expect(await err(asC, { enrollmentId: B.id, proof, wraps: k2w })).toEqual([400, 'validation_failed']);
    expect(await err(asC, { ...base, proof, fingerprint: createHash('sha256').update('바꿔치기').digest('hex') })).toEqual([409, 'fingerprint_mismatch']);
    // 승인 기기가 이미 옮긴 k1(승인 기기의 '열 수 없음' 알림 없음)
    expect(await err(asC, { ...base, proof, wraps: [{ ...k2w[0]!, dataKeyId: k1() }] })).toEqual([409, 'bad_data_key']);
    // 증인 래핑본 없는 DEK: k3의 C 래핑본이 사라졌다(슈퍼유저)
    await t.pg.query(`delete from app.data_key_wrap where data_key_id = $1 and device_key_id = $2`, [k3(), C.deviceId]);
    expect(await err(asC, { ...base, proof, wraps: wraps.filter((w) => w.dataKeyId === k3()) })).toEqual([409, 'bad_data_key']);
    t.clock.now += 6 * 60_000;
    expect(await err(asC, { ...base, proof })).toEqual([403, 'mfa_required']);
    asC = await session(C.deviceId);
    // 아무것도 들어가지 않았다(한 트랜잭션)
    expect(await q(`select 1 from app.data_key_wrap where device_key_id = $1 and data_key_id in ($2, $3)`, [B.deviceId, k2(), k3()])).toEqual([]);
    // 검토 L2: 지문 불일치(키 바꿔치기 신호)만 별도 트랜잭션 감사 1행(meta는 결과 코드, 대상 = 새 기기). 다른 거부는 감사 없음
    expect(
      await q(`select actor_id::text a, entity_type t, entity_id::text e, meta from audit.audit_log where action = 'device_witness_rewrap'`),
    ).toEqual([{ a: A.userId, t: 'device_key', e: B.deviceId, meta: { outcome: 'fingerprint_mismatch' } }]);
  });

  it('증인 재래핑 → 재시도 멱등 → A 건너뛰기는 already_rewrapped(k2)·skipped(k3) → 활성화 → B가 k1·k2 모두 복호화', async () => {
    const { proof, wraps } = await witnessWraps([k2()]);
    const ok = await call('POST', '/devices/enrollments/witness/rewrap', asC, { enrollmentId: B.id, proof, fingerprint: B.fp, wraps });
    expect([ok.statusCode, ok.json()]).toEqual([200, { enrollmentId: B.id, rewrapped: 1, skipped: 0 }]);
    const again = await call('POST', '/devices/enrollments/witness/rewrap', asC, { enrollmentId: B.id, proof, fingerprint: B.fp, wraps });
    expect(again.json()).toEqual({ enrollmentId: B.id, rewrapped: 0, skipped: 1 });
    // 옮긴 키는 증인 목록에서 빠진다(k3는 C 래핑본이 없어 원래 없다) → 확인할 키 없음
    expect((await call('GET', '/devices/enrollments/witness', asC)).json().error.code).toBe('not_found');

    asA = await session(A.deviceId);
    expect(await skipStatus(asA, B, k2())).toBe('already_rewrapped');
    expect(await skipStatus(asA, B, k3())).toBe('skipped'); // 다른 기기 래핑본이 없어 건너뛴다
    expect((await callP('GET', `/devices/enrollments/${B.id}/rewrap`, asA, B.proof)).json().items).toEqual([]);
    const p = (await call('GET', `/devices/enrollments/${B.id}`, asA)).json();
    expect(p).toMatchObject({ status: 'rewrapping', rewrapDone: 3, rewrapTotal: 3 });
    expect((await callP('POST', `/devices/enrollments/${B.id}/activate`, asA, B.proof)).json()).toEqual({ deviceId: B.deviceId });

    // B 세션(dev = B, 최근 MFA)으로 k1(A가 옮김)·k2(C가 옮김) 복호화
    const noDev = await session(A.deviceId);
    const bTok0 = (await call('POST', `/devices/${B.deviceId}/use`, noDev)).json().accessToken as string;
    for (const i of [0, 1]) {
      const r = (await call('GET', `/customers/${customers[i]!.id}/sensitive`, bTok0)).json();
      expect(r.wraps).toHaveLength(1);
      const w = r.wraps[0];
      const dek = await unwrapDek(
        { alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) },
        { deviceKeyId: B.deviceId, keyPair: B.kp },
        { tenantId, dataKeyId: w.dataKeyId },
      );
      const plain = await decryptField(dek, { tenantId, fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note }, unb64(r.medicalNoteEnc));
      expect(new TextDecoder().decode(plain)).toBe(MED[i]);
    }
    // k3은 건너뛰었다(래핑본 없음, 재입력 표시)
    expect((await call('GET', `/customers/${customers[2]!.id}/sensitive`, bTok0)).json().wraps).toEqual([]);
    const a = await q<{ meta: Record<string, unknown> }>(`select meta from audit.audit_log where action = 'device_witness_rewrap' order by id`);
    expect(a.map((x) => x.meta)).toEqual([
      { outcome: 'fingerprint_mismatch' },
      { outcome: 'rewrapped', enrollment_id: B.id, data_key_id: k2(), witness_device_key_id: C.deviceId },
    ]);
  });
});
