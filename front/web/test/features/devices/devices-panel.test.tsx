// @vitest-environment jsdom
// D-053 T1-3: 내 기기 목록·폐기(active는 최근 MFA, 마지막 기기 거부 → 분실 선언 안내), 보안 화면의 기기 상태(승인 대기·추가 요청 입구),
// 분실 파기 뒤 첫 기기 재시작의 mfa_required → 본인 확인 뒤 재시도.
// T1-4 H1: active 기기 폐기는 이 세션 기기(남는 기기)가 폐기 challenge를 열어 proof·issuedAt을 보낸다. '이 기기'·기기 없는 세션은 폐기 버튼 비활성.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { randomBytes } from 'node:crypto';
import { createDataKey, encryptField, uuidV7, wrapDek } from '@bozone/crypto-core';
import { keystore } from '../../../src/platform/keystore';
import { store } from '../../../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from '../../app-harness';

const USER = '33333333-3333-4333-8333-333333333333';
const A = '44444444-4444-4444-8444-444444444444';
const B = '55555555-5555-4555-8555-555555555555';
const ALG = 'hpke-p256-sha256-aes256gcm';
const now = () => Math.floor(Date.now() / 1000);
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
/** 가짜 서버의 폐기 challenge: c를 세션 기기(dev) 공개키로 봉인(문맥 tenantId = 대상 기기 id, 필드 유형 254) */
async function revokeChallenge(devId: string, devPub: string, target: string) {
  const c = new Uint8Array(randomBytes(32));
  const dek = await createDataKey(uuidV7());
  const w = await wrapDek(dek, { deviceKeyId: devId, alg: ALG, publicKey: unb64(devPub) }, { tenantId: target });
  const envelope = await encryptField(dek, { tenantId: target, fieldTypeId: 254 }, c);
  const issuedAt = Date.now();
  return {
    proof: b64(c),
    body: {
      deviceId: target,
      issuedAt,
      expiresAt: new Date(issuedAt + 300_000).toISOString(),
      challenge: { dataKeyId: dek.id, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek), envelope: b64(envelope) },
    },
  };
}
const me = (sec: Partial<ReturnType<typeof ME>['security']>) => ({ ...ME(T1), security: { ...ME(T1).security, ...sec } });
const dev = (id: string, status: string, label: string | null) => ({
  id,
  generation: 1,
  alg: ALG,
  platform: 'browser',
  label,
  status,
  storagePersisted: null,
  createdAt: '2026-11-22T00:00:00Z',
});

beforeEach(async () => {
  await keystore.forget(USER);
  await keystore.forgetPending(USER);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('내 기기', () => {
  it('사용 중·승인 대기만 보이고(폐기됨 숨김) 이 기기 표시, 승인 대기는 등록 취소', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    let items = [dev(A, 'active', '내 PC'), dev(B, 'pending', '내 태블릿'), dev('77777777-7777-4777-8777-777777777777', 'revoked', '옛 폰')];
    const api = fakeApi({
      'GET /v1/devices': () => [200, { items, keySetupDoneAt: null }],
      [`POST /v1/devices/${B}/revoke`]: () => ((items = items.filter((d) => d.id !== B)), [200, { deviceId: B, status: 'revoked' }]),
    });
    renderApp('/security/devices');
    const list = await screen.findByRole('list', { name: '기기 목록' });
    await waitFor(() => expect(list.children).toHaveLength(2));
    expect(screen.getByText('이 기기')).toBeTruthy();
    expect(screen.queryByText('옛 폰')).toBeNull();
    expect(screen.getByText('사용 중 1/3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '내 태블릿 등록 취소' }));
    fireEvent.click(await screen.findByRole('button', { name: '등록 취소' }));
    await waitFor(() => expect(list.children).toHaveLength(1));
    expect(api.calls.find((c) => c.key === `POST /v1/devices/${B}/revoke`)!.body).toEqual({ reason: 'user_revoked' });
    expect(screen.getByRole('link', { name: '이 기기 추가 요청(새 기기)' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '다른 기기 승인(이미 쓰는 기기)' })).toBeTruthy();
  });

  it('사용 중 기기 폐기: 이 기기(남는 기기)의 키로 challenge를 열어 증명과 함께, 이유 선택, 마지막 기기면 분실 선언 안내', async () => {
    // 이 세션 기기 = B(이 브라우저 키), 폐기 대상 = A
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: B }));
    const k = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: B, alg: ALG, keyPair: k.keyPair });
    const ch = await revokeChallenge(B, k.publicKey, A);
    const api = fakeApi({
      'GET /v1/devices': () => [200, { items: [dev(A, 'active', '내 PC'), dev(B, 'active', '내 폰')], keySetupDoneAt: null }],
      [`POST /v1/devices/${A}/revoke/challenge`]: () => [200, ch.body],
      [`POST /v1/devices/${A}/revoke`]: () => [409, { error: { code: 'last_device', message: 'x' } }],
    });
    renderApp('/security/devices');
    fireEvent.click(await screen.findByRole('button', { name: '내 PC 폐기' }));
    fireEvent.click(await screen.findByRole('radio', { name: '브라우저 데이터를 지웠습니다' }));
    fireEvent.click(screen.getByRole('button', { name: '폐기' }));
    expect(await screen.findByText(/마지막 기기는 폐기할 수 없습니다/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '분실 선언 화면으로' })).toBeTruthy();
    expect(api.calls.find((c) => c.key.endsWith('/revoke'))!.body).toEqual({ reason: 'storage_cleared', proof: ch.proof, issuedAt: ch.body.issuedAt });
    expect(Object.keys(store.getState().api.mutations)).toEqual([]);
    expect(JSON.stringify(store.getState())).not.toContain(ch.proof);
    expect(JSON.stringify(store.getState())).not.toContain(ch.body.challenge.envelope);
  });

  it("'이 기기'는 폐기 버튼이 비활성이고 다른 기기·분실 선언으로 안내, 기기 없는 세션은 active 기기 폐기 불가(pending 취소는 가능)", async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: A }));
    const api = fakeApi({ 'GET /v1/devices': () => [200, { items: [dev(A, 'active', '내 PC'), dev(B, 'active', '내 폰')], keySetupDoneAt: null }] });
    renderApp('/security/devices');
    expect(((await screen.findByRole('button', { name: '내 PC 폐기' })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/이 기기는 다른 기기에서 폐기하세요/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '분실 선언' })).toBeTruthy();
    expect((screen.getByRole('button', { name: '내 폰 폐기' }) as HTMLButtonElement).disabled).toBe(false);
    cleanup();
    signedIn(me({ totpEnabled: true, mfaAt: now(), sessionDeviceId: null }));
    fakeApi({ 'GET /v1/devices': () => [200, { items: [dev(A, 'active', '내 PC'), dev(B, 'pending', '내 폰')], keySetupDoneAt: null }] });
    renderApp('/security/devices');
    expect(((await screen.findByRole('button', { name: '내 PC 폐기' })) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/기기가 연결된 세션에서만 폐기할 수 있습니다/)).toBeTruthy();
    expect((screen.getByRole('button', { name: '내 폰 등록 취소' }) as HTMLButtonElement).disabled).toBe(false);
    expect(api.calls.some((c) => c.key.includes('/revoke'))).toBe(false);
  });
});

describe('보안 화면의 기기 상태', () => {
  it('이 브라우저 키가 승인 대기면 진행 상태 링크, 다른 기기가 있으면 추가 요청 링크', async () => {
    signedIn(me({ totpEnabled: true }));
    const { keyPair } = await keystore.generate();
    await keystore.savePending({ userId: USER, deviceId: B, enrollmentId: B, alg: ALG, keyPair, expiresAt: new Date().toISOString() });
    fakeApi({ 'GET /v1/devices': () => [200, { items: [dev(A, 'active', null), dev(B, 'pending', null)] }] });
    renderApp('/security');
    expect(await screen.findByRole('link', { name: '진행 상태 보기' })).toBeTruthy();
    cleanup();
    await keystore.forgetPending(USER);
    fakeApi({ 'GET /v1/devices': () => [200, { items: [dev(A, 'active', null)] }] });
    renderApp('/security');
    expect(await screen.findByRole('link', { name: '이 기기 추가 요청하기' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '기기를 모두 잃었을 때(키 분실 선언)' })).toBeTruthy();
  });

  it('파기된 세대의 옛 키만 남았으면 첫 기기로 다시 등록, 서버가 최근 TOTP를 요구하면 본인 확인 뒤 재시도', async () => {
    const stale = me({ totpEnabled: true, mfaAt: now() - 600 });
    signedIn(stale);
    const { keyPair } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: A, alg: ALG, keyPair });
    let fresh = false;
    const api = fakeApi({
      'GET /v1/devices': () => [200, { items: [dev(A, 'revoked', null)] }],
      'POST /v1/devices/first': () =>
        fresh
          ? [201, { deviceId: B, accessToken: 'k2', expiresIn: 900 }]
          : [403, { error: { code: 'mfa_required', message: '2단계 인증을 다시 확인해 주세요.' } }],
      'POST /v1/auth/totp/verify': () => ((fresh = true), [200, { accessToken: 'f1', expiresIn: 900 }]),
      'GET /v1/me': () => [200, me({ totpEnabled: true, mfaAt: fresh ? now() : now() - 600, sessionDeviceId: fresh ? B : null })],
      'POST /v1/me/key-setup-ack': () => [200, { keySetupDoneAt: new Date().toISOString() }],
    });
    renderApp('/security');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기를 첫 기기로 등록' }));
    await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(store.getState().session.accessToken).toBe('k2'));
    expect(api.calls.filter((c) => c.key === 'POST /v1/devices/first')).toHaveLength(2);
    expect((await keystore.load(USER))?.deviceId).toBe(B);
  });
});
