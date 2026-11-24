// @vitest-environment jsdom
// D-053 T1-3(FN-056): 기기 추가 화면 — 새 기기 요청(코드·지문·대기·연결), 승인 기기(코드 → challenge 열기 → 지문 대조 → 재래핑 → 활성화),
// 중단 후 재개(같은 화면·주소 ?e=), mfa_required step-up, 오류 분기(증명 불일치·잠김·N1 건너뛰기(D-055)·유예 중), store에 코드·증명·challenge·래핑본이 남지 않음.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, screen } from '@testing-library/react';
import { randomBytes } from 'node:crypto';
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
} from '@bozone/crypto-core';
import { keystore } from '../../../src/platform/keystore';
import { fingerprintOf } from '../../../src/platform/keystore/enroll';
import { retryDelay } from '../../../src/platform/api/recovery';
import { authApi } from '../../../src/platform/api';
import { completeLogin } from '../../../src/features/auth/flow';
import { localDeviceId } from '../../../src/features/security/device';
import { enrollPoll } from '../../../src/features/devices/flows';
import { store } from '../../../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from '../../app-harness';

// WebCrypto(HPKE 재래핑) 연산 + 전체 테스트 부하에서 findBy*/waitFor 기본 1000ms가 모자라 간헐 실패 → 이 파일에서만 15초(단언 불변)
configure({ asyncUtilTimeout: 15_000 });
vi.setConfig({ testTimeout: 30_000 }); // 같은 이유로 테스트 본문 기본 5초도 부하에서 초과

const USER = '33333333-3333-4333-8333-333333333333';
const A = '44444444-4444-4444-8444-444444444444';
const B = '55555555-5555-4555-8555-555555555555';
const ENR = '66666666-6666-4666-8666-666666666666';
const ALG = 'hpke-p256-sha256-aes256gcm';
const CODE = '918273';
const OLD = '77777777-7777-4777-8777-777777777777';
const dev = (id: string, status: string) => ({ id, generation: 1, alg: ALG, platform: 'browser', label: null, status, storagePersisted: null, createdAt: '2026-11-22T00:00:00Z' });
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const now = () => Math.floor(Date.now() / 1000);
const me = (sec: Partial<ReturnType<typeof ME>['security']>) => ({ ...ME(T1), security: { ...ME(T1).security, ...sec } });
const err = (status: number, code: string, message = code): [number, unknown] => [status, { error: { code, message } }];

type Handler = (body: unknown, init: RequestInit) => [number, unknown] | Promise<[number, unknown]>;
/** 경로 패턴(정규식)으로 고르는 가짜 API(app-harness fakeApi는 정확한 키만 받으므로 Proxy로 감싼다) */
function patternApi(routes: [RegExp, Handler][]) {
  const table = new Proxy({} as Record<string, Handler>, {
    get: (_t, key) => (typeof key === 'string' ? routes.find(([re]) => re.test(key))?.[1] : undefined),
  });
  return fakeApi(table);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(async () => {
  await keystore.forget(USER);
  await keystore.forgetPending(USER);
  for (const a of await keystore.listApprovals(USER)) await keystore.forgetApproval(USER, a.enrollmentId);
  enrollPoll.ms = 10;
  retryDelay.ms = 1;
});

/** 직렬화한 store에 비밀(코드·증명·challenge 조각·래핑본)이 없는지. 민감 query는 keepUnusedDataFor 0이라 다음 틱에 비워진다 */
async function expectStoreClean(secrets: string[]) {
  await act(async () => new Promise((r) => setTimeout(r, 20)));
  const s = store.getState();
  expect(Object.keys(s.api.mutations)).toEqual([]);
  const json = JSON.stringify(s);
  for (const x of secrets) expect(json).not.toContain(x);
  expect(Object.keys(s.api.queries).filter((k) => k.startsWith('listEnrollmentRewrap'))).toEqual([]);
}

describe('새 기기(요청 측)', () => {
  it('요청 → 코드·지문 표시(키는 이 기기에만) → 승인 대기 → 활성화되면 이 세션에 연결', async () => {
    signedIn(me({ totpEnabled: true }));
    let status = 'pending';
    let pub = '';
    const api = patternApi([
      [/^POST \/v1\/devices\/enrollments$/, async (b) => {
        pub = (b as { publicKey: string }).publicKey;
        return [201, { enrollmentId: ENR, deviceId: B, code: CODE, fingerprint: await fingerprintOf(pub), expiresAt: new Date(Date.now() + 600_000).toISOString() }];
      }],
      [/^GET \/v1\/devices\/enrollments\/6/, () => [200, { enrollmentId: ENR, status, rewrapTotal: status === 'rewrapping' ? 4 : null, rewrapDone: status === 'rewrapping' ? 2 : 0 }]],
      [/^GET \/v1\/devices$/, () => [200, { items: [dev(B, status === 'done' ? 'active' : 'pending')], keySetupDoneAt: null }]],
      [/^POST \/v1\/devices\/5.*\/use$/, () => [200, { deviceId: B, accessToken: 'b1', expiresIn: 900 }]],
      [/^GET \/v1\/me$/, () => [200, me({ totpEnabled: true, sessionDeviceId: B })]],
    ]);
    renderApp('/security/devices/add');
    fireEvent.change(await screen.findByLabelText('기기 이름'), { target: { value: '내 태블릿' } });
    fireEvent.click(screen.getByRole('button', { name: '등록 요청' }));
    expect((await screen.findByLabelText('등록 코드')).textContent).toBe(CODE);
    const fp = await fingerprintOf(pub);
    expect(screen.getByLabelText('이 기기 지문').getAttribute('data-fingerprint')).toBe(fp);
    expect(screen.getByLabelText('이 기기 지문').children).toHaveLength(16);
    const body = api.calls.find((c) => c.key === 'POST /v1/devices/enrollments')!.body as object;
    expect(Object.keys(body).sort()).toEqual(['alg', 'label', 'platform', 'publicKey']); // 개인키는 나가지 않는다
    // 새 키는 대기 행에만 있다(사용 중 키 슬롯은 비어 있음, 검토 M1)
    expect(await keystore.load(USER)).toBeNull();
    expect((await keystore.loadPending(USER))?.deviceId).toBe(B);
    status = 'rewrapping';
    expect(await screen.findByText('2/4')).toBeTruthy();
    status = 'done';
    expect(await screen.findByText(/이 기기가 등록되어 연결되었습니다/)).toBeTruthy();
    expect(store.getState().session.accessToken).toBe('b1');
    // 활성화 확인 뒤에만 사용 중 키로 승격
    expect((await keystore.load(USER))?.deviceId).toBe(B);
    expect(await keystore.loadPending(USER)).toBeNull();
    await expectStoreClean([CODE]);
  });

  it('등록이 취소되면(증명 불일치·만료 등) 대기 키만 정리하고 새 키로 다시 요청하도록 안내(옛 키 행은 그대로)', async () => {
    signedIn(me({ totpEnabled: true }));
    const old = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: OLD, alg: ALG, keyPair: old.keyPair }); // 폐기된 옛 키
    patternApi([
      [/^GET \/v1\/devices$/, () => [200, { items: [dev(OLD, 'revoked'), dev(B, 'revoked')], keySetupDoneAt: null }]],
      [/^POST \/v1\/devices\/enrollments$/, async (b) => [201, { enrollmentId: ENR, deviceId: B, code: CODE, fingerprint: await fingerprintOf((b as { publicKey: string }).publicKey), expiresAt: new Date().toISOString() }]],
      [/^GET \/v1\/devices\/enrollments\//, () => [200, { enrollmentId: ENR, status: 'cancelled', rewrapTotal: null, rewrapDone: 0 }]],
    ]);
    renderApp('/security/devices/add');
    fireEvent.click(await screen.findByRole('button', { name: '등록 요청' }));
    expect(await screen.findByText(/새 키로 다시 만듭니다/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '다시 요청' })).toBeTruthy();
    expect(await keystore.loadPending(USER)).toBeNull();
    expect((await keystore.load(USER))?.deviceId).toBe(OLD);
  });

  it('코드 대조 전 만료: 대기 기기를 서버에서 폐기하고 대기 행만 지운다', async () => {
    signedIn(me({ totpEnabled: true }));
    const kp = await keystore.generate();
    await keystore.savePending({ userId: USER, deviceId: B, enrollmentId: ENR, alg: ALG, keyPair: kp.keyPair, expiresAt: '2020-01-01T00:00:00Z' });
    const api = patternApi([
      [/^GET \/v1\/devices$/, () => [200, { items: [dev(B, 'pending')], keySetupDoneAt: null }]],
      [/^GET \/v1\/devices\/enrollments\//, () => [200, { enrollmentId: ENR, status: 'pending', rewrapTotal: null, rewrapDone: 0 }]],
      [/^POST \/v1\/devices\/5.*\/revoke$/, () => [200, { deviceId: B, status: 'revoked' }]],
    ]);
    renderApp('/security/devices/add');
    expect(await screen.findByText(/코드 사용 시간\(10분\)이 지났습니다/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === `POST /v1/devices/${B}/revoke`)?.body).toEqual({ reason: 'user_revoked' });
    expect(await keystore.loadPending(USER)).toBeNull();
  });

  it('새로고침 뒤: 이 브라우저 키가 승인 대기면 지문을 다시 보여 주고 기다리며, 분실 유예 중 요청은 안내', async () => {
    signedIn(me({ totpEnabled: true }));
    const kp = await keystore.generate();
    await keystore.savePending({ userId: USER, deviceId: B, enrollmentId: ENR, alg: ALG, keyPair: kp.keyPair, expiresAt: new Date(Date.now() + 600_000).toISOString() });
    patternApi([
      [/^GET \/v1\/devices$/, () => [200, { items: [dev(B, 'pending')], keySetupDoneAt: null }]],
      [/^GET \/v1\/devices\/enrollments\//, () => [200, { enrollmentId: ENR, status: 'pending', rewrapTotal: null, rewrapDone: 0 }]],
    ]);
    renderApp('/security/devices/add');
    expect(await screen.findByText(/코드를 다시 볼 수는 없습니다/)).toBeTruthy();
    expect(screen.getByLabelText('이 기기 지문').getAttribute('data-fingerprint')).toBe(await fingerprintOf(kp.publicKey));
    cleanup();
    await keystore.forgetPending(USER);
    patternApi([[/^POST \/v1\/devices\/enrollments$/, () => err(423, 'keys_loss_pending', '분실 선언 유예 중')]]);
    renderApp('/security/devices/add');
    fireEvent.click(await screen.findByRole('button', { name: '등록 요청' }));
    expect(await screen.findByText(/분실 선언 유예 중이라 기기를 추가할 수 없습니다/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '키 분실 상태 보기' })).toBeTruthy();
  });
});

describe('요청 측 사용 중 키 보존(검토 M1·S4, L3)', () => {
  async function mainKey() {
    const k = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: A, alg: ALG, keyPair: k.keyPair });
    return k;
  }

  it('S4: 이 브라우저에 사용 중 키가 있고 세션 연결(/use)이 실패하면 요청 폼 없이 "다시 확인"만, 키는 그대로. 다시 확인하면 연결', async () => {
    signedIn(me({ totpEnabled: true }));
    await mainKey();
    let useFails = true;
    const api = patternApi([
      [/^GET \/v1\/devices$/, () => [200, { items: [dev(A, 'active')], keySetupDoneAt: null }]],
      [/^POST \/v1\/devices\/4.*\/use$/, () => (useFails ? err(500, 'internal_error', '실패') : [200, { deviceId: A, accessToken: 'a1', expiresIn: 900 }])],
      [/^GET \/v1\/me$/, () => [200, me({ totpEnabled: true, sessionDeviceId: A })]],
    ]);
    renderApp('/security/devices/add');
    expect(await screen.findByRole('button', { name: '다시 확인' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '등록 요청' })).toBeNull();
    expect(api.calls.some((c) => c.key === 'POST /v1/devices/enrollments')).toBe(false);
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    useFails = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }));
    expect(await screen.findByText(/이 기기가 등록되어 연결되었습니다/)).toBeTruthy();
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    expect(await keystore.loadPending(USER)).toBeNull();
  });

  it('기기 목록을 받지 못하면(확인 실패) 요청 폼을 열지 않는다', async () => {
    signedIn(me({ totpEnabled: true }));
    await mainKey();
    patternApi([[/^GET \/v1\/devices$/, () => err(500, 'internal_error', '실패')]]);
    renderApp('/security/devices/add');
    expect(await screen.findByRole('button', { name: '다시 확인' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '등록 요청' })).toBeNull();
  });

  it('요청 직전 재확인: 폼을 연 뒤 옛 키가 active로 보이거나 확인이 실패하면 요청하지 않고 키 행은 그대로', async () => {
    signedIn(me({ totpEnabled: true }));
    await mainKey();
    let mode: 'revoked' | 'active' | 'fail' = 'revoked';
    const api = patternApi([
      [/^GET \/v1\/devices$/, () => (mode === 'fail' ? err(500, 'internal_error', '실패') : [200, { items: [dev(A, mode)], keySetupDoneAt: null }])],
    ]);
    renderApp('/security/devices/add');
    const submit = await screen.findByRole('button', { name: '등록 요청' });
    mode = 'active';
    fireEvent.click(submit);
    expect(await screen.findByText(/이미 사용 중인 기기 키가 있습니다/)).toBeTruthy();
    mode = 'fail';
    fireEvent.click(screen.getByRole('button', { name: '등록 요청' }));
    expect(await screen.findByText('실패')).toBeTruthy();
    expect(api.calls.some((c) => c.key === 'POST /v1/devices/enrollments')).toBe(false);
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    expect(await keystore.loadPending(USER)).toBeNull();
  });

  it('활성화 확인 뒤 승격: 옛 키가 폐기됐으면 대기 키로 바꾸고, 옛 키가 아직 active면 승격하지 않는다', async () => {
    signedIn(me({ totpEnabled: true }));
    await mainKey();
    const kp = await keystore.generate();
    await keystore.savePending({ userId: USER, deviceId: B, enrollmentId: ENR, alg: ALG, keyPair: kp.keyPair, expiresAt: new Date(Date.now() + 600_000).toISOString() });
    let aStatus = 'active';
    patternApi([
      [/^GET \/v1\/devices$/, () => [200, { items: [dev(A, aStatus), dev(B, 'active')], keySetupDoneAt: null }]],
      [/^POST \/v1\/devices\/5.*\/use$/, () => [200, { deviceId: B, accessToken: 'b1', expiresIn: 900 }]],
      [/^GET \/v1\/me$/, () => [200, me({ totpEnabled: true, sessionDeviceId: B })]],
    ]);
    renderApp('/security/devices/add');
    expect(await screen.findByRole('button', { name: '다시 확인' })).toBeTruthy();
    expect((await keystore.load(USER))?.deviceId).toBe(A);
    aStatus = 'revoked';
    fireEvent.click(screen.getByRole('button', { name: '다시 확인' }));
    expect(await screen.findByText(/이 기기가 등록되어 연결되었습니다/)).toBeTruthy();
    expect((await keystore.load(USER))?.deviceId).toBe(B);
    expect(await keystore.loadPending(USER)).toBeNull();
  });

  it('L3: 대기 키만 있으면 로그인 때 기기 연결(/use)을 부르지 않는다', async () => {
    const kp = await keystore.generate();
    await keystore.savePending({ userId: USER, deviceId: B, enrollmentId: ENR, alg: ALG, keyPair: kp.keyPair, expiresAt: new Date().toISOString() });
    const api = fakeApi({ 'GET /v1/me': () => [200, ME(T1)] });
    const r = await completeLogin(authApi, 'a1', undefined, localDeviceId);
    expect(r.token).toBe('a1');
    expect(api.calls.filter((c) => c.key.includes('/use'))).toHaveLength(0);
  });
});

/** 승인 기기 쪽 가짜 서버: A 앞 래핑 DEK n개, 코드 대조 시 A 공개키로 소지 증명 challenge 봉인, 누락 목록 페이지(2개씩).
 *  confirm 뒤 목록·제출·활성화는 x-approver-proof 헤더가 c와 같아야 한다(T1-4 M2). 재봉인 GET은 같은 c를 다시 봉인한다 */
async function approverServer(n: number) {
  const a = await keystore.generate();
  await keystore.save({ userId: USER, deviceId: A, alg: ALG, keyPair: a.keyPair });
  const bKp: DeviceKeyPair = await generateDeviceKeyPair();
  const bPub = b64(await exportDevicePublicKey(bKp));
  const deks = [];
  for (let i = 0; i < n; i++) {
    const dek = await createDataKey(uuidV7());
    const w = await wrapDek(dek, { deviceKeyId: A, alg: ALG, publicKey: unb64(a.publicKey) }, { tenantId: T1 });
    deks.push({
      id: dek.id,
      text: `진료 메모 ${i}`,
      envelope: await encryptField(dek, { tenantId: T1, fieldTypeId: 2 }, new TextEncoder().encode(`진료 메모 ${i}`)),
      wrap: { alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) } as { alg: string; enc: string; wrappedDek: string } | null,
    });
  }
  deks.sort((x, y) => (x.id < y.id ? -1 : 1));
  const s = {
    status: 'pending',
    proof: '',
    c: null as Uint8Array | null,
    challenge: null as null | { dataKeyId: string; alg: string; enc: string; wrappedDek: string; envelope: string },
    got: new Map<string, { alg: string; enc: string; wrappedDek: string }>(),
    /** 복구 불가로 건너뛴 DEK(D-055)와, 다른 기기가 열 수 있다고 거부할 DEK */
    skipped: new Set<string>(),
    otherDevice: new Set<string>(),
    fail: [] as [RegExp, [number, unknown]][],
    deks,
    bKp,
    bPub,
    me: me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }),
    /** 재래핑 목록에 실을 새 기기 공개키(바꿔치기 시험) */
    listPub: bPub,
  };
  const failOnce = (key: string): [number, unknown] | undefined => {
    const i = s.fail.findIndex(([re]) => re.test(key));
    return i < 0 ? undefined : s.fail.splice(i, 1)[0]![1];
  };
  /** c(없으면 새로)를 A 공개키로 봉인 */
  const seal = async () => {
    if (!s.c) {
      s.c = new Uint8Array(randomBytes(32));
      s.proof = b64(s.c);
    }
    const dek = await createDataKey(uuidV7());
    const envelope = await encryptField(dek, { tenantId: ENR, fieldTypeId: 255 }, s.c);
    const w = await wrapDek(dek, { deviceKeyId: A, alg: ALG, publicKey: unb64(a.publicKey) }, { tenantId: ENR });
    s.challenge = { dataKeyId: dek.id, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek), envelope: b64(envelope) };
    return s.challenge;
  };
  const proofOk = (init: RequestInit) => new Headers(init.headers).get('x-approver-proof') === s.proof && s.proof !== '';
  const noProof = err(403, 'approver_proof_required');
  const routes: [RegExp, Handler][] = [
    [/^POST \/v1\/devices\/enrollments\/verify$/, async (b) => {
      if ((b as { code: string }).code !== CODE) return err(400, 'enroll_code_invalid', '코드가 맞지 않습니다. 남은 시도 4회');
      s.c = null;
      await seal();
      s.status = 'code_verified';
      return [200, { enrollmentId: ENR, remainingAttempts: 5, newDevice: { id: B, alg: ALG, publicKey: bPub, fingerprint: await fingerprintOf(bPub), platform: 'browser', label: '내 태블릿' }, approverChallenge: s.challenge }];
    }],
    [/^POST \/v1\/devices\/enrollments\/6.*\/confirm$/, async (b) => {
      const body = b as { fingerprint: string; approverProof: string };
      if (body.approverProof !== s.proof) return (s.status = 'cancelled'), err(403, 'approver_proof_invalid');
      if (body.fingerprint !== (await fingerprintOf(bPub))) return err(409, 'fingerprint_mismatch');
      s.status = 'rewrapping';
      return [200, { enrollmentId: ENR, rewrapTotal: n }];
    }],
    [/^GET \/v1\/devices\/enrollments\/6.*\/challenge$/, async () =>
      s.status === 'code_verified' || s.status === 'rewrapping'
        ? [200, { enrollmentId: ENR, status: s.status, newDevice: { id: B, alg: ALG, publicKey: s.listPub, fingerprint: await fingerprintOf(s.listPub), platform: 'browser', label: '내 태블릿' }, approverChallenge: await seal() }]
        : err(409, 'enroll_state')],
    [/^GET \/v1\/devices\/enrollments\/6[^/]*$/, () => [200, { enrollmentId: ENR, status: s.status, rewrapTotal: n, rewrapDone: s.got.size }]],
    // 본인 확인(TOTP) 다이얼로그: 새 토큰과 내 정보(시험에서는 MFA가 계속 오래된 것으로)
    [/^POST \/v1\/auth\/totp\/verify$/, () => [200, { accessToken: 'f1', expiresIn: 900 }]],
    [/^GET \/v1\/me$/, () => [200, s.me]],
  ];
  // 목록·제출·활성화는 쿼리(after·limit)·상태를 봐야 해서 아래 Proxy에서 키 전체로 판단한다
  const list = (key: string, init: RequestInit): [number, unknown] => {
    const f = failOnce(key);
    if (f) return f;
    if (!proofOk(init)) return noProof;
    const q = new URLSearchParams(key.split('?')[1] ?? '');
    const after = q.get('after');
    const limit = Math.min(Number(q.get('limit') ?? 100), 2);
    const missing = s.deks.filter((d) => !s.got.has(d.id) && !s.skipped.has(d.id) && (!after || d.id > after));
    const page = missing.slice(0, limit);
    return [200, { enrollmentId: ENR, newDevice: { id: B, alg: ALG, publicKey: s.listPub }, items: page.map((d) => ({ dataKeyId: d.id, tenantId: T1, approverWrap: d.wrap })), nextAfter: missing.length > page.length ? page.at(-1)!.id : null }];
  };
  const submit = (key: string, b: unknown, init: RequestInit): [number, unknown] => {
    const f = failOnce(key);
    if (f) return f;
    if (!proofOk(init)) return noProof;
    let skipped = 0;
    for (const w of (b as { wraps: { dataKeyId: string; alg: string; enc: string; wrappedDek: string }[] }).wraps)
      if (s.got.has(w.dataKeyId)) skipped++;
      else s.got.set(w.dataKeyId, w);
    return [200, { enrollmentId: ENR, status: s.status, rewrapTotal: n, rewrapDone: s.got.size, skipped }];
  };
  const activate = (key: string, init: RequestInit): [number, unknown] => {
    const f = failOnce(key);
    if (f) return f;
    if (!proofOk(init)) return noProof;
    if (s.got.size + s.skipped.size < n) return err(409, 'rewrap_incomplete');
    s.status = 'done';
    return [200, { deviceId: B }];
  };
  const skip = (key: string, b: unknown, init: RequestInit): [number, unknown] => {
    const f = failOnce(key);
    if (f) return f;
    if (!proofOk(init)) return noProof;
    const id = (b as { dataKeyId: string }).dataKeyId;
    if (s.got.has(id)) return err(409, 'already_rewrapped');
    if (s.otherDevice.has(id)) return err(409, 'other_device_can_open');
    s.skipped.add(id);
    return [200, { enrollmentId: ENR, status: s.status, rewrapTotal: n, rewrapDone: s.got.size + s.skipped.size, reentries: 1 }];
  };
  const table = new Proxy({} as Record<string, Handler>, {
    get: (_t, key) => {
      if (typeof key !== 'string') return undefined;
      if (/^GET \/v1\/devices\/enrollments\/6.*\/rewrap/.test(key)) return (_b: unknown, i: RequestInit) => list(key, i);
      if (/^POST \/v1\/devices\/enrollments\/6.*\/rewrap$/.test(key)) return (b: unknown, i: RequestInit) => submit(key, b, i);
      if (/^POST \/v1\/devices\/enrollments\/6.*\/rewrap\/skip$/.test(key)) return (b: unknown, i: RequestInit) => skip(key, b, i);
      if (/^POST \/v1\/devices\/enrollments\/6.*\/activate$/.test(key)) return (_b: unknown, i: RequestInit) => activate(key, i);
      if (/^POST \/v1\/devices\/5.*\/revoke$/.test(key)) return () => ((s.status = 'cancelled'), [200, { deviceId: B, status: 'revoked' }]);
      const f = failOnce(key);
      if (f) return () => f;
      return routes.find(([re]) => re.test(key))?.[1];
    },
  });
  const api = fakeApi(table);
  /** 새 기기(B)가 받은 래핑본으로 원문을 연다 = 등록 → 승인 → 복호화 */
  const decryptAllAsB = async () => {
    const out = [];
    for (const d of s.deks) {
      const w = s.got.get(d.id)!;
      const dek = await unwrapDek({ alg: w.alg, enc: unb64(w.enc), wrappedDek: unb64(w.wrappedDek) }, { deviceKeyId: B, keyPair: bKp }, { tenantId: T1, dataKeyId: d.id });
      out.push(new TextDecoder().decode(await decryptField(dek, { tenantId: T1, fieldTypeId: 2 }, d.envelope)));
    }
    return out;
  };
  return { s, api, decryptAllAsB };
}

async function enterCodeAndConfirm(code = CODE) {
  fireEvent.change(await screen.findByLabelText('새 기기의 6자리 코드'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: '코드 확인' }));
}
async function checkFingerprintAndApprove(button = '승인하고 키 옮기기') {
  await screen.findByLabelText('새 기기 지문');
  const approve = screen.getByRole('button', { name: button }) as HTMLButtonElement;
  expect(approve.disabled).toBe(true); // 지문 대조 확인 전에는 승인할 수 없다
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(approve);
}

describe('승인 기기', () => {
  it('코드 → challenge 열기 → 지문 대조 → 재래핑(페이지) → 활성화, 새 기기가 원문을 연다. store에 비밀 없음', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api, decryptAllAsB } = await approverServer(5);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    expect((await screen.findByLabelText('새 기기 지문')).getAttribute('data-fingerprint')).toBe(await fingerprintOf(s.bPub));
    // 기기 이름은 지문 아래 보조 텍스트로만, 판단 기준이 아님을 밝힌다(M3a 검토 L1)
    expect(screen.getByText(/기기가 보고한 이름: 내 태블릿 — 새 기기가 정한 값이라 확인 기준이 아닙니다/)).toBeTruthy();
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    const confirm = api.calls.find((c) => c.key.endsWith('/confirm'))!.body as { fingerprint: string; approverProof: string };
    expect(confirm).toEqual({ fingerprint: await fingerprintOf(s.bPub), approverProof: s.proof });
    expect(api.calls.filter((c) => /\/rewrap$/.test(c.key) && c.key.startsWith('POST'))).toHaveLength(3);
    expect(await decryptAllAsB()).toEqual(s.deks.map((d) => d.text));
    // 요청 본문에 평문·DEK 원문 없음(래핑본과 공개키·증명만)
    for (const c of api.calls) expect(JSON.stringify(c.body ?? '')).not.toContain('진료 메모');
    await expectStoreClean([CODE, s.proof, s.challenge!.envelope, s.challenge!.wrappedDek, ...s.deks.map((d) => d.wrap!.wrappedDek), ...[...s.got.values()].map((w) => w.wrappedDek)]);
  });

  it('재래핑 중단 후 재개: 실패하면 "이어서 진행"으로 남은 키부터, 기기 목록 링크(?e=)로 다시 열면 확인했던 지문과 자동 대조해 이어 간다', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api, decryptAllAsB } = await approverServer(6);
    // 두 번째 페이지 제출에서 서버 오류(첫 제출은 통과)
    let submits = 0;
    const origFetch = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (input instanceof Request && input.method === 'POST' && /\/rewrap$/.test(input.url) && ++submits === 2)
        return new Response(JSON.stringify({ error: { code: 'internal_error', message: '잠시 후 다시' } }), { status: 500 });
      return origFetch(input, init);
    });
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/남은 키부터 이어서 옮깁니다/)).toBeTruthy();
    expect(s.got.size).toBe(2);
    expect(s.status).toBe('rewrapping');
    // 화면을 떠났다가(재로그인 포함) 기기 목록의 링크로 다시 연다: 확인 기록과 자동 대조(검토 M2·L4)
    cleanup();
    vi.stubGlobal('fetch', origFetch);
    expect(api.calls.some((c) => c.key.includes(`/confirm`))).toBe(true);
    expect(await keystore.loadApproval(USER, ENR)).toMatchObject({ newDeviceId: B, fingerprint: await fingerprintOf(s.bPub) });
    api.fn.mockClear();
    renderApp('/security/devices');
    fireEvent.click(await screen.findByRole('link', { name: '진행 중인 승인 이어 가기' }));
    expect(await screen.findByText(/확인했던 새 기기 지문과 일치합니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '이어서 진행' }));
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(s.got.size).toBe(6);
    expect(api.calls.filter((c) => c.key.endsWith('/confirm'))).toHaveLength(1); // 재개는 confirm을 다시 하지 않는다
    expect((await decryptAllAsB()).every((t) => t.startsWith('진료 메모'))).toBe(true);
    expect(await keystore.listApprovals(USER)).toEqual([]); // 완료하면 확인 기록을 지운다
  });

  it('M2: 재개 때 서버가 다른 공개키를 주면 확인 기록과 자동 대조해 중단(이어서 진행 없음), 등록 취소 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api } = await approverServer(4);
    await keystore.saveApproval(USER, { enrollmentId: ENR, newDeviceId: B, fingerprint: await fingerprintOf(s.bPub) });
    s.status = 'rewrapping';
    const { publicKey: evil } = await keystore.generate();
    s.listPub = evil;
    renderApp(`/security/devices/approve?e=${ENR}`);
    expect(await screen.findByText(/새 기기의 키가 확인한 지문과 다릅니다/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '이어서 진행' })).toBeNull();
    expect(screen.queryByLabelText('새 기기 지문')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '등록 취소(대기 기기 폐기)' }));
    expect(await screen.findByText(/등록을 취소했습니다/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === `POST /v1/devices/${B}/revoke`)).toBeTruthy();
    expect(api.calls.some((c) => c.key.startsWith('POST') && c.key.endsWith('/rewrap'))).toBe(false);
    expect(await keystore.listApprovals(USER)).toEqual([]);
  });

  it('확인 기록이 없는 재개(다른 브라우저)는 새 기기 화면을 다시 열어 사람이 대조', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s } = await approverServer(2);
    s.status = 'rewrapping';
    renderApp(`/security/devices/approve?e=${ENR}`);
    expect(await screen.findByText(/지문 확인 기록이 없어 다시 대조합니다/)).toBeTruthy();
    await checkFingerprintAndApprove('이어서 키 옮기기');
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(s.got.size).toBe(2);
  });

  it('T1-4 S3: 처음 진행인데 옮길 키가 이미 모두 채워져 있으면(내가 낸 것 0) 활성화하지 않고 등록 취소 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api } = await approverServer(3);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await screen.findByLabelText('새 기기 지문');
    for (const d of s.deks) s.got.set(d.id, { alg: ALG, enc: 'x', wrappedDek: 'garbage' }); // 공격자가 먼저 쓰레기 래핑본을 채움
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/옮겨야 할 키가 이미 모두 옮겨져 있었습니다/)).toBeTruthy();
    expect(api.calls.some((c) => c.key.endsWith('/activate'))).toBe(false);
    expect(api.calls.some((c) => c.key.startsWith('POST') && c.key.endsWith('/rewrap'))).toBe(false);
    expect(screen.getByRole('button', { name: '등록 취소(대기 기기 폐기)' })).toBeTruthy();
    expect(s.status).toBe('rewrapping');
  });

  it('T1-4 M2·R3: 지문 확인 전(code_verified)에 새로고침해도 재봉인 GET으로 같은 증명을 다시 열어 승인을 이어 간다', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api } = await approverServer(2);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await screen.findByLabelText('새 기기 지문');
    const first = s.proof;
    cleanup();
    api.fn.mockClear();
    renderApp(`/security/devices/approve?e=${ENR}`);
    expect((await screen.findByLabelText('새 기기 지문')).getAttribute('data-fingerprint')).toBe(await fingerprintOf(s.bPub));
    await checkFingerprintAndApprove('승인하고 키 옮기기');
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(api.calls.some((c) => c.key === `GET /v1/devices/enrollments/${ENR}/challenge`)).toBe(true);
    expect((api.calls.find((c) => c.key.endsWith('/confirm'))!.body as { approverProof: string }).approverProof).toBe(first);
    expect(s.got.size).toBe(2);
    await expectStoreClean([first, s.challenge!.envelope]);
  });

  it('L2: 재래핑 중 새 기기 키가 바뀌면 멈추고 "이어서 진행" 대신 등록 취소를 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api } = await approverServer(4);
    const { publicKey: evil } = await keystore.generate();
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    s.listPub = evil; // confirm 뒤 목록에서 바꿔치기
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/새 기기의 키가 확인한 지문과 다릅니다/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '이어서 진행' })).toBeNull();
    expect(screen.getByRole('button', { name: '등록 취소(대기 기기 폐기)' })).toBeTruthy();
    expect(api.calls.some((c) => c.key.startsWith('POST') && c.key.endsWith('/rewrap'))).toBe(false);
  });

  it('L1: 지문 단계에도 사기 경고', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    await approverServer(1);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await screen.findByLabelText('새 기기 지문');
    expect(screen.getByText(/지금 본인이 직접 들고 있지 않다면 승인하지 마세요/)).toBeTruthy();
  });

  it('같은 화면에서 "이어서 진행"(503 retry가 계속돼 멈춘 뒤)', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s } = await approverServer(3);
    for (let i = 0; i < 4; i++) s.fail.push([/^GET .*\/rewrap/, err(503, 'retry')]); // 1회 + 재시도 3회
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/서버가 바빠 멈췄습니다/)).toBeTruthy();
    expect(s.got.size).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: '이어서 진행' }));
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(s.got.size).toBe(3);
  });

  it('최근 MFA가 지나면 본인 확인 다이얼로그(TOTP): 코드 확인 전, 그리고 재래핑 중 mfa_required 뒤 같은 요청을 이어 간다', async () => {
    const stale = me({ totpEnabled: true, mfaAt: now() - 600, sessionDeviceId: A });
    signedIn(stale);
    const { s, api } = await approverServer(4);
    s.me = stale; // 다이얼로그 뒤 내 정보도 MFA가 오래된 것으로 → 다음 mfa_required에서 다시 묻는다
    s.fail.push([/^POST .*\/rewrap$/, err(403, 'mfa_required')]);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    for (let i = 0; i < 2; i++) {
      await screen.findByRole('dialog', { name: '본인 확인' });
      fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
      fireEvent.click(screen.getByRole('button', { name: '확인' }));
      if (i === 0) await checkFingerprintAndApprove();
    }
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(s.got.size).toBe(4);
    expect(api.calls.filter((c) => c.key === 'POST /v1/auth/totp/verify')).toHaveLength(2);
  });

  it('오류 분기: 증명 불일치(등록 취소 → 새 키로 재요청), 잠김, 남은 시도 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s } = await approverServer(1);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm('000000');
    expect(await screen.findByText(/남은 시도 4회/)).toBeTruthy();
    s.fail.push([/^POST .*\/confirm$/, err(403, 'approver_proof_invalid')]);
    await enterCodeAndConfirm();
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/승인 확인 값이 맞지 않아 이 등록은 취소되었습니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '새 코드 입력' }));
    s.fail.push([/^POST .*\/verify$/, err(423, 'enroll_locked')]);
    await enterCodeAndConfirm();
    expect(await screen.findByText(/5번 틀려 이 등록이 잠겼습니다/)).toBeTruthy();
  });

  it('지문이 다르면 등록 취소(대기 기기 폐기)', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api } = await approverServer(1);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    fireEvent.click(await screen.findByRole('button', { name: '지문이 다릅니다 · 등록 취소' }));
    expect(await screen.findByText(/등록을 취소했습니다/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === `POST /v1/devices/${B}/revoke`)?.body).toEqual({ reason: 'user_revoked' });
    expect(api.calls.some((c) => c.key.endsWith('/confirm'))).toBe(false);
    expect(s.status).toBe('cancelled');
  });

  it('N1(D-055): 풀 수 없는 키가 있으면 확인 전에는 활성화하지 않고, "재입력 대상으로 표시하고 계속"을 누르면 건너뛰기 → 활성화. store에 비밀 없음', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api, decryptAllAsB } = await approverServer(3);
    const bad = s.deks[1]!;
    bad.wrap = { ...bad.wrap!, wrappedDek: b64(new Uint8Array(randomBytes(48))) }; // 쓰레기 래핑본(서명 링크 고객 등)
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await checkFingerprintAndApprove();
    expect(await screen.findByText(/이 기기로 열 수 없는 암호 키 1개가 있습니다\. 이 항목은 복구할 수 없습니다/)).toBeTruthy();
    expect(screen.getByText(/이 등록에서만\s*복구 불가로 처리됩니다/)).toBeTruthy();
    expect(api.calls.some((c) => c.key.endsWith('/activate'))).toBe(false);
    expect(api.calls.some((c) => c.key.endsWith('/skip'))).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '재입력 대상으로 표시하고 계속' }));
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    const skips = api.calls.filter((c) => c.key.endsWith('/rewrap/skip'));
    expect(skips.map((c) => c.body)).toEqual([{ dataKeyId: bad.id }]);
    expect([...s.skipped]).toEqual([bad.id]); // 가짜 서버는 x-approver-proof가 c와 같을 때만 받는다
    expect(api.calls.filter((c) => c.key.endsWith('/activate'))).toHaveLength(1);
    // 나머지 키는 새 기기가 연다
    const opened = s.deks.filter((d) => d.id !== bad.id).map((d) => d.text);
    s.deks = s.deks.filter((d) => d.id !== bad.id);
    expect(await decryptAllAsB()).toEqual(opened);
    await expectStoreClean([CODE, s.proof, s.challenge!.envelope, bad.wrap.wrappedDek, ...[...s.got.values()].map((w) => w.wrappedDek)]);
  });

  it('N1(D-055 L2·I8): 다른 기기에 래핑본이 있는 키는 막히고(409) 나머지는 건너뛴다 → "앞서 1개 항목" 안내 + 다시 시도·등록 취소, 증인 확인 뒤 다시 시도하면 활성화', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api } = await approverServer(3);
    s.deks[0]!.wrap = null;
    s.deks[1]!.wrap = null;
    s.otherDevice.add(s.deks[0]!.id);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await checkFingerprintAndApprove();
    fireEvent.click(await screen.findByRole('button', { name: '재입력 대상으로 표시하고 계속' }));
    expect(await screen.findByText(/앞서 1개 항목은 이미 이 등록에서 재입력 대상으로 표시했습니다/)).toBeTruthy();
    expect(screen.getByText(/남은 1개 키는 다른 기기에도 있어 건너뛰지 않았습니다/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '등록 취소(대기 기기 폐기)' })).toBeTruthy();
    // 먼저 그 기기에서 확인(알림·새 기기로 옮기기, D053-M3a). 폐기는 그 기기를 쓸 수 없을 때의 최후 수단 — 어느 기기·되돌릴 수 없음(검토 Low)
    expect(screen.getByText(/열 수 있는 키는 새 기기 지문을\s*대조한 뒤 새 기기로 옮깁니다/)).toBeTruthy();
    expect(screen.getByText(/그 다른 기기를 더 쓸 수 없을 때\(분실·고장\)만/)).toBeTruthy();
    expect(screen.getByText(/이 키를 가진 다른 기기, 지금 쓰는 이 기기 아님/)).toBeTruthy();
    expect(screen.getByText(/폐기는 되돌릴 수 없고/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '기기 관리' }).getAttribute('href')).toBe('/security/devices');
    expect(screen.queryByRole('button', { name: '이어서 진행' })).toBeNull();
    expect(api.calls.some((c) => c.key.endsWith('/activate'))).toBe(false);
    // 막힌 키도 서버에 알림이 남도록 두 키 모두 보냈다
    expect(api.calls.filter((c) => c.key.endsWith('/rewrap/skip'))).toHaveLength(2);
    expect([...s.skipped]).toEqual([s.deks[1]!.id]);
    // 다른 기기가 증인으로 알렸다(서버 상태 변화) → 다시 시도하면 건너뛰기 → 재래핑 → 활성화
    s.otherDevice.clear();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(s.skipped.size).toBe(2);
    expect(api.calls.filter((c) => c.key.endsWith('/activate'))).toHaveLength(1);
  });

  it('교차 쓰레기(D053-M3a): 막힌 키를 다른 기기가 증인으로 새 기기에 옮기면 다시 시도에서 already_rewrapped를 옮긴 것으로 보고 활성화, B가 모두 복호화', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const { s, api, decryptAllAsB } = await approverServer(2);
    const k2 = s.deks[1]!;
    const realWrap = k2.wrap!;
    k2.wrap = { ...realWrap, wrappedDek: b64(new Uint8Array(randomBytes(48))) }; // A 앞은 쓰레기, 다른 기기(C)는 연다
    s.otherDevice.add(k2.id);
    renderApp('/security/devices/approve');
    await enterCodeAndConfirm();
    await checkFingerprintAndApprove();
    fireEvent.click(await screen.findByRole('button', { name: '재입력 대상으로 표시하고 계속' }));
    expect(await screen.findByText(/남은 1개 키는 다른 기기에도 있어 건너뛰지 않았습니다/)).toBeTruthy();
    // 증인 C가 k2를 B 공개키로 재래핑해 냈다(서버 상태 변화)
    const dek = await unwrapDek({ alg: realWrap.alg, enc: unb64(realWrap.enc), wrappedDek: unb64(realWrap.wrappedDek) }, await keystore.forUser(USER).loadDevice(), { tenantId: T1, dataKeyId: k2.id });
    const bw = await wrapDek(dek, { deviceKeyId: B, alg: ALG, publicKey: unb64(s.bPub) }, { tenantId: T1 });
    s.got.set(k2.id, { alg: bw.alg, enc: b64(bw.enc), wrappedDek: b64(bw.wrappedDek) });
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText(/새 기기를 승인했습니다/)).toBeTruthy();
    expect(s.skipped.size).toBe(0); // 아무것도 건너뛰지 않았다(재입력 없음)
    expect(api.calls.filter((c) => c.key.endsWith('/activate'))).toHaveLength(1);
    expect(await decryptAllAsB()).toEqual(s.deks.map((d) => d.text));
  });

  it('TOTP 미등록이면 승인 대신 2단계 인증 등록 유도(N25), 세션 기기가 없으면 안내', async () => {
    signedIn(me({ totpEnabled: false, sessionDeviceId: A }));
    fakeApi({});
    renderApp('/security/devices/approve');
    expect(await screen.findByRole('link', { name: '보안 설정에서 2단계 인증 등록하기' })).toBeTruthy();
    expect(screen.queryByLabelText('새 기기의 6자리 코드')).toBeNull();
    cleanup();
    signedIn(me({ totpEnabled: true, sessionDeviceId: null }));
    renderApp('/security/devices/approve');
    expect(await screen.findByText(/이 세션에 연결된 기기가 없어 승인할 수 없습니다/)).toBeTruthy();
  });
});

describe('증인 기기(D-055 L2)', () => {
  /** 이 기기(A) 키로 봉인한 증인 challenge + 확인할 키 2개(하나는 열림, 하나는 쓰레기) */
  async function witnessServer(fieldTypeId = 253) {
    const a = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: A, alg: ALG, keyPair: a.keyPair });
    const c = new Uint8Array(randomBytes(32));
    const proof = b64(c);
    const cdek = await createDataKey(uuidV7());
    const cw = await wrapDek(cdek, { deviceKeyId: A, alg: ALG, publicKey: unb64(a.publicKey) }, { tenantId: ENR });
    const challenge = {
      dataKeyId: cdek.id,
      alg: cw.alg,
      enc: b64(cw.enc),
      wrappedDek: b64(cw.wrappedDek),
      envelope: b64(await encryptField(cdek, { tenantId: ENR, fieldTypeId }, c)),
    };
    const items = [];
    for (const garbage of [false, true]) {
      const dek = await createDataKey(uuidV7());
      const w = await wrapDek(dek, { deviceKeyId: A, alg: ALG, publicKey: unb64(a.publicKey) }, { tenantId: T1 });
      items.push({ dataKeyId: dek.id, tenantId: T1, wrap: { alg: w.alg, enc: b64(w.enc), wrappedDek: garbage ? b64(new Uint8Array(randomBytes(w.wrappedDek.length))) : b64(w.wrappedDek) } });
    }
    const bKp = await generateDeviceKeyPair();
    const bPub = b64(await exportDevicePublicKey(bKp));
    const newDevice = { id: B, alg: ALG, publicKey: bPub, fingerprint: await fingerprintOf(bPub), platform: 'browser', label: '내 태블릿' };
    return { proof, challenge, items, newDevice, bKp };
  }
  const witnessGet = (w: Awaited<ReturnType<typeof witnessServer>>) => (): [number, unknown] => [200, { enrollmentId: ENR, challenge: w.challenge, newDevice: w.newDevice, items: w.items }];

  it('열 수 있는 키는 알리지 않고(새 기기로 옮기기 안내), 열 수 없는 키만 알린다. store에 비밀 없음', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const w = await witnessServer();
    const api = patternApi([
      [/^GET \/v1\/devices\/enrollments\/witness$/, witnessGet(w)],
      [/^POST \/v1\/devices\/enrollments\/witness$/, (b) => [200, { ...(b as object), recorded: true }]],
    ]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    expect(await screen.findByText(/이 기기는 키 1개를 열 수 있습니다/)).toBeTruthy();
    expect(screen.getByText(/이 기기로도 열 수 없는 키가 1개 있습니다/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '이 기기도 열 수 없다고 알리기' }));
    expect(await screen.findByText(/열 수 없는 키 1개를 알렸습니다/)).toBeTruthy();
    // 열 수 있는 키는 아직 옮기지 않았으므로 '다시 시도' 안내는 아직 없다
    expect(screen.queryByText(/승인 중인 기기에서 \[다시 시도\]/)).toBeNull();
    const posts = api.calls.filter((x) => x.key === 'POST /v1/devices/enrollments/witness');
    expect(posts.map((x) => x.body)).toEqual([{ enrollmentId: ENR, dataKeyId: w.items[1]!.dataKeyId, proof: w.proof }]);
    await expectStoreClean([w.proof, w.challenge.envelope, w.challenge.wrappedDek, ...w.items.map((i) => i.wrap.wrappedDek)]);
    expect(Object.keys(store.getState().api.queries).filter((k) => k.startsWith('getEnrollmentWitness'))).toEqual([]);
  });

  it('증인 봉투는 필드 253 문맥으로만 열린다(승인 255로 봉인하면 증인 문구로 중단), 증인 증명 불일치는 증인 문구로 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const wrong = await witnessServer(255);
    const api = patternApi([
      [/^GET \/v1\/devices\/enrollments\/witness$/, witnessGet(wrong)],
    ]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    // Info Ia: 기기 키로는 열렸지만 봉투 문맥이 다르다 — 기기 키 문제와 다른 문구·코드
    expect(await screen.findByText(/서버가 보낸 증인 확인 값의 봉투가 이 용도와 맞지 않습니다\(기기 키 문제가 아닙니다\).*\[CONTEXT_MISMATCH\]/)).toBeTruthy();
    expect(screen.queryByText(/이 기기의 키로 증인 확인 값을 열 수 없습니다/)).toBeNull();
    expect(api.calls.some((x) => x.key === 'POST /v1/devices/enrollments/witness')).toBe(false);
    cleanup();
    const w = await witnessServer();
    patternApi([
      [/^GET \/v1\/devices\/enrollments\/witness$/, witnessGet(w)],
      [/^POST \/v1\/devices\/enrollments\/witness$/, () => err(403, 'witness_proof_invalid', '서버 문구')],
    ]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    // 최후 수단(승인 중인 기기 폐기) 안내: 어느 기기·되돌릴 수 없음·등록 취소(검토 Low)
    expect((await screen.findByRole('link', { name: '기기 관리' })).getAttribute('href')).toBe('/security/devices');
    expect(screen.getByText(/승인 중인 기기를\s*폐기하면 진행 중인 이 등록도 취소되므로/)).toBeTruthy();
    expect(screen.getByText(/폐기는 되돌릴 수 없고/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '이 기기도 열 수 없다고 알리기' }));
    expect(await screen.findByText(/증인 확인 값이 맞지 않습니다/)).toBeTruthy();
    expect(screen.getByRole('button', { name: '이 기기로 확인' })).toBeTruthy();
  });

  it('D053-M3a: 열 수 있는 키는 지문 대조(체크) 전에는 옮길 수 없고, 대조 뒤 새 기기 공개키로 재래핑해 낸다(재개 목록 404로 끝) → 다시 시도 안내. store에 비밀 없음', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const w = await witnessServer();
    let moved = false;
    const api = patternApi([
      [/^GET \/v1\/devices\/enrollments\/witness$/, () => (moved ? err(404, 'not_found') : witnessGet(w)())],
      [/^POST \/v1\/devices\/enrollments\/witness$/, (b) => [200, { ...(b as object), recorded: true }]],
      [/^POST \/v1\/devices\/enrollments\/witness\/rewrap$/, (b) => ((moved = true), [200, { enrollmentId: ENR, rewrapped: (b as { wraps: unknown[] }).wraps.length, skipped: 0 }])],
    ]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    // 승인 측과 같은 지문 표시(공개키로 다시 계산한 값)
    const fp = await screen.findByRole('list', { name: '새 기기 지문' });
    expect(fp.getAttribute('data-fingerprint')).toBe(w.newDevice.fingerprint);
    // 기기 이름은 지문 아래 보조 텍스트로만, 판단 기준이 아님을 밝힌다(M3a 검토 L1)
    const name = screen.getByText(/기기가 보고한 이름: 내 태블릿 — 새 기기가 정한 값이라 확인 기준이 아닙니다/);
    expect(name.tagName).toBe('SMALL');
    expect(fp.compareDocumentPosition(name) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); // 지문 뒤(덜 눈에 띄게)
    expect(screen.getByText(/판단 기준은 지문뿐입니다/)).toBeTruthy();
    const moveBtn = screen.getByRole('button', { name: '열 수 있는 키 1개를 새 기기로 옮기기' });
    expect((moveBtn as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(moveBtn);
    expect(api.calls.some((x) => x.key === 'POST /v1/devices/enrollments/witness/rewrap')).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: '새 기기 화면의 지문과 모두 같습니다' }));
    fireEvent.click(screen.getByRole('button', { name: '열 수 있는 키 1개를 새 기기로 옮기기' }));
    expect(await screen.findByText(/키 1개를 새 기기로 옮겼습니다/)).toBeTruthy();
    const post = api.calls.filter((x) => x.key === 'POST /v1/devices/enrollments/witness/rewrap');
    expect(post).toHaveLength(1);
    const body = post[0]!.body as { enrollmentId: string; proof: string; fingerprint: string; wraps: { dataKeyId: string; alg: string; enc: string; wrappedDek: string }[] };
    expect([body.enrollmentId, body.proof, body.fingerprint]).toEqual([ENR, w.proof, w.newDevice.fingerprint]);
    expect(body.wraps.map((x) => Object.keys(x).sort())).toEqual([['alg', 'dataKeyId', 'enc', 'wrappedDek']]);
    // 새 기기(B) 개인키로 열린다 = 이 기기가 연 DEK를 B 공개키로 다시 래핑했다
    const x = body.wraps[0]!;
    expect(x.dataKeyId).toBe(w.items[0]!.dataKeyId);
    await unwrapDek({ alg: x.alg, enc: unb64(x.enc), wrappedDek: unb64(x.wrappedDek) }, { deviceKeyId: B, keyPair: w.bKp }, { tenantId: T1, dataKeyId: x.dataKeyId });
    // 열 수 없는 키도 알리면 '다시 시도' 안내
    fireEvent.click(screen.getByRole('button', { name: '이 기기도 열 수 없다고 알리기' }));
    expect(await screen.findByText(/승인 중인 기기에서 \[다시 시도\]를 눌러 주세요/)).toBeTruthy();
    await expectStoreClean([w.proof, w.challenge.envelope, w.challenge.wrappedDek, x.wrappedDek, ...w.items.map((i) => i.wrap.wrappedDek)]);
    expect(Object.keys(store.getState().api.queries).filter((k) => k.startsWith('getEnrollmentWitness'))).toEqual([]);
  });

  it('D053-M3a 키 바꿔치기: 서버 지문이 공개키와 다르면 확인에서 중단, 옮기는 중 새 기기 공개키가 바뀌면(대조한 지문과 다름) 내지 않는다', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const w = await witnessServer();
    const evil = b64(await exportDevicePublicKey(await generateDeviceKeyPair()));
    const lie = { ...w, newDevice: { ...w.newDevice, publicKey: evil } }; // 지문은 진짜 B 것, 공개키는 공격자 것
    const api = patternApi([[/^GET \/v1\/devices\/enrollments\/witness$/, witnessGet(lie)]]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    expect(await screen.findByText(/서버가 보낸 새 기기 지문이 공개키와 맞지 않습니다/)).toBeTruthy();
    cleanup();
    let n = 0;
    const swapped = { ...w, newDevice: { ...w.newDevice, publicKey: evil, fingerprint: await fingerprintOf(evil) } };
    const api2 = patternApi([
      // 첫 조회(사람이 대조)는 진짜 B, 옮길 때 다시 받은 목록은 공격자 키(지문도 그에 맞춤)
      [/^GET \/v1\/devices\/enrollments\/witness$/, () => (n++ === 0 ? witnessGet(w)() : witnessGet(swapped)())],
      [/^POST \/v1\/devices\/enrollments\/witness\/rewrap$/, () => [200, { enrollmentId: ENR, rewrapped: 1, skipped: 0 }]],
    ]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: '새 기기 화면의 지문과 모두 같습니다' }));
    fireEvent.click(screen.getByRole('button', { name: '열 수 있는 키 1개를 새 기기로 옮기기' }));
    expect(await screen.findByText(/새 기기의 키가 대조한 지문과 다릅니다\. 키를 옮기지 않았습니다/)).toBeTruthy();
    expect(api.calls.concat(api2.calls).some((x) => x.key === 'POST /v1/devices/enrollments/witness/rewrap')).toBe(false);
    expect(screen.getByRole('button', { name: '이 기기로 확인' })).toBeTruthy();
  });

  it('확인할 키가 없으면(404) 안내만', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    patternApi([[/^GET \/v1\/devices\/enrollments\/witness$/, () => err(404, 'not_found')]]);
    renderApp('/security/devices/witness');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기로 확인' }));
    expect(await screen.findByText(/지금 이 기기에서 확인할 키가 없습니다/)).toBeTruthy();
  });
});
