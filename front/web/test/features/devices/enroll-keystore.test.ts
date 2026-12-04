// D-053 T1-3: platform/keystore/enroll — 새 기기 키 등록(지문 대조 후 저장), 승인 기기 소지 증명 열기, 재래핑(풀 수 없는 키 분류),
// 재래핑 반복의 재개·mfa_required step-up·503 retry·중단·지문 바꿔치기 거부.
import 'fake-indexeddb/auto';
import { randomBytes } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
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
import { keystore } from '../../../src/platform/keystore';
import {
  enrollThisDevice,
  FingerprintMismatch,
  fingerprintOf,
  openApproverChallenge,
  rewrapForNewDevice,
  runRewrap,
  type RewrapItem,
  type RewrapPort,
} from '../../../src/platform/keystore/enroll';

const USER = '33333333-3333-4333-8333-333333333333';
const T1 = '11111111-1111-4111-8111-111111111111';
const A = '44444444-4444-4444-8444-444444444444';
const B = '55555555-5555-4555-8555-555555555555';
const ALG = 'hpke-p256-sha256-aes256gcm';
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const ENR = '66666666-6666-4666-8666-666666666666';
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));

let aPub: string;
let bKp: DeviceKeyPair;
let bPub: string;
beforeEach(async () => {
  await keystore.forget(USER);
  const a = await keystore.generate();
  aPub = a.publicKey;
  await keystore.save({ userId: USER, deviceId: A, alg: ALG, keyPair: a.keyPair });
  bKp = await generateDeviceKeyPair();
  bPub = b64(await exportDevicePublicKey(bKp));
  await keystore.forgetPending(USER);
});
/** 사람이 대조한 새 기기(id·지문) */
const exp = async () => ({ fingerprint: await fingerprintOf(bPub), deviceId: B });

/** 서버가 하듯 A 앞으로 래핑한 DEK와 그 DEK로 암호화한 봉투 */
async function dekForA(text: string) {
  const dek = await createDataKey(uuidV7());
  const w = await wrapDek(dek, { deviceKeyId: A, alg: ALG, publicKey: unb64(aPub) }, { tenantId: T1 });
  const envelope = await encryptField(dek, { tenantId: T1, fieldTypeId: 2 }, new TextEncoder().encode(text));
  return {
    item: { dataKeyId: dek.id, tenantId: T1, approverWrap: { alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) } },
    envelope,
  };
}
async function openWithB(w: { dataKeyId: string; tenantId: string; alg: string; enc: string; wrappedDek: string }, envelope: Uint8Array) {
  const dek = await unwrapDek({ alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) }, { deviceKeyId: B, keyPair: bKp }, w);
  return new TextDecoder().decode(await decryptField(dek, { tenantId: w.tenantId, fieldTypeId: 2 }, envelope));
}

describe('새 기기 등록(요청 측) — 대기 행(검토 M1)', () => {
  const resp = async (pub: string) => ({
    deviceId: B,
    enrollmentId: ENR,
    fingerprint: (await fingerprintOf(pub)).toUpperCase(),
    expiresAt: '2026-11-23T00:10:00Z',
    code: '918273',
  });
  it('서버 지문이 같을 때만 대기 행에 저장하고, 사용 중 키 슬롯(A)은 그대로 둔다. 공개키만 보낸다', async () => {
    let sent: object | null = null;
    const r = await enrollThisDevice(USER, async (body) => ((sent = body), resp(body.publicKey)));
    expect(Object.keys(sent!).sort()).toEqual(['alg', 'publicKey']);
    expect(r.code).toBe('918273');
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    const p = await keystore.loadPending(USER);
    expect(p).toMatchObject({ userId: USER, deviceId: B, enrollmentId: ENR, expiresAt: '2026-11-23T00:10:00Z' });
    expect(p?.keyPair.privateKey.extractable).toBe(false);
  });

  it('지문이 다르면 아무 행도 저장하지 않고 오류', async () => {
    await expect(
      enrollThisDevice(USER, async () => ({ ...(await resp(bPub)), fingerprint: 'ab'.repeat(32) })),
    ).rejects.toThrow(/지문/);
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    expect(await keystore.loadPending(USER)).toBeNull();
  });

  it('승격은 비교 후 교체: 사용 중 슬롯이 확인한 값과 다르면 거부(살아 있는 키 보존), 맞으면 대기 키가 사용 중 키가 된다', async () => {
    await enrollThisDevice(USER, async (b) => resp(b.publicKey));
    await expect(keystore.promotePending(USER, B, null)).rejects.toThrow(/바뀌어/); // A가 있는데 "없음"으로 확인한 경우
    await expect(keystore.promotePending(USER, 'other', A)).rejects.toThrow(/대기 중인 키/);
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    expect((await keystore.loadPending(USER))?.deviceId).toBe(B);
    await keystore.promotePending(USER, B, A);
    expect((await keystore.load(USER))?.deviceId).toBe(B);
    expect(await keystore.loadPending(USER)).toBeNull();
  });

  it('대기 키 정리는 그 키일 때만(그 사이 새로 요청한 키는 남긴다), 사용 중 슬롯은 건드리지 않는다', async () => {
    await enrollThisDevice(USER, async (b) => resp(b.publicKey));
    await keystore.forgetPending(USER, 'other');
    expect((await keystore.loadPending(USER))?.deviceId).toBe(B);
    await keystore.forgetPending(USER, B);
    expect(await keystore.loadPending(USER)).toBeNull();
    expect((await keystore.load(USER))?.deviceId).toBe(A);
  });

  it('승인 확인 기록(공개값): 등록별 저장·목록·삭제, 다른 사용자와 섞이지 않는다', async () => {
    const fp = await fingerprintOf(bPub);
    await keystore.saveApproval(USER, { enrollmentId: ENR, newDeviceId: B, fingerprint: fp });
    await keystore.saveApproval('99999999-9999-4999-8999-999999999999', { enrollmentId: A, newDeviceId: B, fingerprint: fp });
    expect(await keystore.loadApproval(USER, ENR)).toMatchObject({ enrollmentId: ENR, newDeviceId: B, fingerprint: fp });
    expect((await keystore.listApprovals(USER)).map((a) => a.enrollmentId)).toEqual([ENR]);
    await keystore.forgetApproval(USER, ENR);
    expect(await keystore.listApprovals(USER)).toEqual([]);
    expect((await keystore.load(USER))?.deviceId).toBe(A); // 기기 키 행과 섞이지 않는다
  });
});

describe('소지 증명 challenge 열기(승인 기기)', () => {
  async function seal(enrollmentId: string, to: string, c: Uint8Array) {
    const dek = await createDataKey(uuidV7());
    const envelope = await encryptField(dek, { tenantId: enrollmentId, fieldTypeId: 255 }, c);
    const w = await wrapDek(dek, { deviceKeyId: A, alg: ALG, publicKey: unb64(to) }, { tenantId: enrollmentId });
    return { dataKeyId: dek.id, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek), envelope: b64(envelope) };
  }
  it('승인 기기 키로 열어 32바이트 base64url(43자)', async () => {
    const c = new Uint8Array(randomBytes(32));
    const enr = uuidV7();
    const proof = await openApproverChallenge(USER, enr, await seal(enr, aPub, c));
    expect(proof).toBe(b64(c));
    expect(proof).toHaveLength(43);
  });
  it('다른 등록 문맥이나 다른 기기 공개키로 봉인한 값은 열지 못한다', async () => {
    const c = new Uint8Array(randomBytes(32));
    await expect(openApproverChallenge(USER, uuidV7(), await seal(uuidV7(), aPub, c))).rejects.toThrow(/열 수 없습니다/);
    const enr = uuidV7();
    await expect(openApproverChallenge(USER, enr, await seal(enr, bPub, c))).rejects.toThrow(/열 수 없습니다/);
  });
});

describe('재래핑(승인 기기)', () => {
  it('풀 수 있는 키는 새 기기 공개키로 다시 래핑(새 기기가 원문 복호화), 래핑본 없음·깨진 래핑본은 unrecoverable', async () => {
    const ok = await dekForA('메모 1');
    const broken = await dekForA('메모 2');
    broken.item.approverWrap.wrappedDek = b64(new Uint8Array(48));
    const none: RewrapItem = { dataKeyId: uuidV7(), tenantId: T1, approverWrap: null };
    const r = await rewrapForNewDevice(USER, { id: B, alg: ALG, publicKey: bPub }, [ok.item, broken.item, none]);
    expect(r.unrecoverable).toEqual([broken.item.dataKeyId, none.dataKeyId]);
    expect(r.wraps).toHaveLength(1);
    expect(await openWithB(r.wraps[0]!, ok.envelope)).toBe('메모 1');
  });
});

/** 재래핑 상태를 가진 가짜 서버(누락 목록만 id 순으로, 페이지 2개씩) */
async function fakeServer(n: number, opts: { pageSize?: number } = {}) {
  const deks = await Promise.all(Array.from({ length: n }, (_, i) => dekForA(`메모 ${i}`)));
  const items = deks.map((d) => d.item).sort((x, y) => (x.dataKeyId < y.dataKeyId ? -1 : 1));
  const got = new Map<string, { dataKeyId: string; tenantId: string; alg: string; enc: string; wrappedDek: string }>();
  const fail: { list: unknown[]; submit: unknown[] } = { list: [], submit: [] };
  const calls = { list: 0, submit: 0, stepUp: 0 };
  let newPub = bPub;
  const port: RewrapPort = {
    stepUp: async () => (calls.stepUp++, true),
    sleep: async () => undefined,
    async listPage(after) {
      calls.list++;
      const f = fail.list.shift();
      if (f) throw f;
      const missing = items.filter((i) => !got.has(i.dataKeyId) && (!after || i.dataKeyId > after));
      const page = missing.slice(0, opts.pageSize ?? 2);
      return { newDevice: { id: B, alg: ALG, publicKey: newPub }, items: page, nextAfter: missing.length > page.length ? page.at(-1)!.dataKeyId : null };
    },
    async submit(wraps) {
      calls.submit++;
      const f = fail.submit.shift();
      if (f) throw f;
      let skipped = 0;
      for (const w of wraps)
        if (got.has(w.dataKeyId)) skipped++;
        else got.set(w.dataKeyId, w);
      return { rewrapDone: got.size, rewrapTotal: n, skipped };
    },
  };
  return { deks, got, fail, calls, port, setNewPub: (p: string) => (newPub = p) };
}
const err = (status: number, code: string) => ({ status, data: { error: { code, message: code } } });

describe('재래핑 반복(runRewrap)', () => {
  it('페이지를 끝까지 돌아 누락 0 → complete, 새 기기가 모든 원문을 연다', async () => {
    const s = await fakeServer(5);
    const seen: number[] = [];
    const r = await runRewrap(USER, await exp(), s.port, { resumed: false, onProgress: (p) => seen.push(p.done) });
    expect(r).toMatchObject({ kind: 'complete', skippedUnexpected: false, progress: { done: 5, total: 5 } });
    expect(seen).toEqual([2, 4, 5]);
    for (const d of s.deks) expect(await openWithB(s.got.get(d.item.dataKeyId)!, d.envelope)).toMatch(/^메모 \d$/);
  });

  it('중단 후 재개: 실패한 지점부터 누락 목록만 다시 받아 끝낸다(이미 올린 것은 다시 보내지 않음)', async () => {
    const s = await fakeServer(5);
    s.fail.submit.push(undefined, err(500, 'internal_error')); // 두 번째 페이지 제출에서 실패
    await expect(runRewrap(USER, await exp(), s.port, { resumed: false })).rejects.toMatchObject({ status: 500 });
    expect(s.got.size).toBe(2);
    const r = await runRewrap(USER, await exp(), s.port, { resumed: true });
    expect(r).toMatchObject({ kind: 'complete', progress: { done: 5, skipped: 0 } });
    expect(s.got.size).toBe(5);
  });

  it('사용자가 중단하면 paused(aborted), 다시 부르면 남은 것부터', async () => {
    const s = await fakeServer(5);
    const ac = new AbortController();
    const r = await runRewrap(USER, await exp(), s.port, {
      resumed: false,
      signal: ac.signal,
      onProgress: () => ac.abort(),
    });
    expect(r).toMatchObject({ kind: 'paused', reason: 'aborted', sent: true });
    expect(s.got.size).toBe(2);
    expect(await runRewrap(USER, await exp(), s.port, { resumed: true })).toMatchObject({ kind: 'complete' });
  });

  it('403 mfa_required → step-up 뒤 같은 요청 재시도, step-up 거절이면 paused(mfa)', async () => {
    const s = await fakeServer(3);
    s.fail.submit.push(err(403, 'mfa_required'));
    expect(await runRewrap(USER, await exp(), s.port, { resumed: false })).toMatchObject({ kind: 'complete' });
    expect(s.calls.stepUp).toBe(1);
    const t = await fakeServer(3);
    t.port.stepUp = async () => false;
    t.fail.list.push(err(403, 'mfa_required'));
    expect(await runRewrap(USER, await exp(), t.port, { resumed: false })).toMatchObject({ kind: 'paused', reason: 'mfa', sent: false });
  });

  it('503 retry는 재시도(재시도 뒤 skipped는 이상 신호가 아님), 계속되면 paused(retry)', async () => {
    const s = await fakeServer(3);
    s.fail.list.push(err(503, 'retry'));
    expect(await runRewrap(USER, await exp(), s.port, { resumed: false })).toMatchObject({ kind: 'complete' });
    const t = await fakeServer(3);
    t.fail.list.push(...Array.from({ length: 4 }, () => err(503, 'retry')));
    expect(await runRewrap(USER, await exp(), t.port, { resumed: false })).toMatchObject({ kind: 'paused', reason: 'retry', sent: false });
    // 보내기에서 멈추면 응답을 못 받았어도 서버에 들어갔을 수 있다 — sent 로 알린다(다음 진행은 재개로 본다)
    const u = await fakeServer(3);
    u.fail.submit.push(...Array.from({ length: 4 }, () => err(503, 'retry')));
    expect(await runRewrap(USER, await exp(), u.port, { resumed: false })).toMatchObject({ kind: 'paused', reason: 'retry', sent: true });
  });

  it('처음 진행인데 서버가 이미 있던 래핑본을 건너뛰었다고 하면 skippedUnexpected', async () => {
    const s = await fakeServer(2);
    const submit = s.port.submit;
    s.port.submit = async (w) => ({ ...(await submit(w)), skipped: 1 });
    expect(await runRewrap(USER, await exp(), s.port, { resumed: false })).toMatchObject({ kind: 'complete', skippedUnexpected: true });
  });

  it('이 기기로 풀 수 없는 키가 있으면 incomplete(N1, 활성화하지 않음)', async () => {
    const s = await fakeServer(3);
    s.deks[1]!.item.approverWrap = null as never;
    const r = await runRewrap(USER, await exp(), s.port, { resumed: false });
    expect(r).toMatchObject({ kind: 'incomplete', unrecoverable: [s.deks[1]!.item.dataKeyId] });
  });

  it('D-055: 옮길 키가 모두 풀 수 없는 키면(처음 진행, 낸 것 0) 이상 신호가 아니라 incomplete', async () => {
    const s = await fakeServer(2);
    for (const d of s.deks) d.item.approverWrap = null as never;
    const r = await runRewrap(USER, await exp(), s.port, { resumed: false, expectedTotal: 2 });
    expect(r).toMatchObject({ kind: 'incomplete' });
    expect((r as { unrecoverable: string[] }).unrecoverable).toHaveLength(2);
  });

  it('D-055: 풀 수 없는 키가 있어도, 옮길 수 있던 나머지를 누가 먼저 채웠으면(낸 것 0) suspicious가 먼저다', async () => {
    const s = await fakeServer(3);
    s.deks[0]!.item.approverWrap = null as never;
    for (const d of s.deks.slice(1)) s.got.set(d.item.dataKeyId, { ...d.item, alg: ALG, enc: 'x', wrappedDek: 'x' });
    expect(await runRewrap(USER, await exp(), s.port, { resumed: false, expectedTotal: 3 })).toMatchObject({ kind: 'suspicious' });
  });

  it('목록의 새 기기 공개키·id가 사람이 대조한 것과 다르면 아무것도 올리지 않고 FingerprintMismatch', async () => {
    const s = await fakeServer(2);
    s.setNewPub(b64(await exportDevicePublicKey(await generateDeviceKeyPair())));
    await expect(runRewrap(USER, await exp(), s.port, { resumed: false })).rejects.toBeInstanceOf(FingerprintMismatch);
    expect(s.calls.submit).toBe(0);
    const t = await fakeServer(2);
    await expect(runRewrap(USER, { ...(await exp()), deviceId: A }, t.port, { resumed: false })).rejects.toBeInstanceOf(
      FingerprintMismatch,
    );
    expect(t.calls.submit).toBe(0);
  });
});
