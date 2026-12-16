// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { decryptWithDevice, encryptFieldsForRecipients, keystore } from '../src/platform/keystore';
import { completeLogin } from '../src/features/auth/flows';
import { authApi } from '../src/platform/api';
import { isMfaFresh, StepUpProvider, useStepUp } from '../src/features/security/components/StepUp';
import { localDeviceId } from '../src/features/security/flows';
import { useSessionStore } from '../src/state/session';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// TASK-031(웹): IndexedDB 기기 키(extractable:false), 첫 기기 등록, 로그인 시 기기 연결, 재인증(5분), 보안 화면
const USER = '33333333-3333-4333-8333-333333333333';
const DEV = '44444444-4444-4444-8444-444444444444';
beforeEach(async () => {
  await keystore.forget(USER);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const meWith = (sec: Partial<ReturnType<typeof ME>['security']>) => ({ ...ME(T1), security: { ...ME(T1).security, ...sec } });

describe('키스토어', () => {
  it('키쌍은 extractable:false로 IndexedDB에 저장·복원되고, 다른 사람 행과 섞이지 않는다', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    expect(keyPair.privateKey.extractable).toBe(false);
    expect(publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/); // P-256 비압축 65B
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    const back = await keystore.load(USER);
    expect(back?.deviceId).toBe(DEV);
    expect(back?.keyPair.privateKey.extractable).toBe(false);
    expect(await keystore.load('other')).toBeNull();
  });

  it('암호화 도우미: 받는 기기에 래핑 → 이 기기 키로 복호화(왕복)', async () => {
    const { keyPair, publicKey } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    const { dataKey, envelopes } = await encryptFieldsForRecipients(
      { tenantId: T1, generation: 1, recipients: [{ deviceKeyId: DEV, alg: 'hpke-p256-sha256-aes256gcm', publicKey }] },
      [{ fieldTypeId: 1, plaintext: '900101-1234567' }],
    );
    expect(envelopes[0]).not.toContain('1234567');
    const w = dataKey.wraps[0]!;
    const [plain] = await decryptWithDevice(USER, T1, { dataKeyId: dataKey.id, alg: w.alg, enc: w.enc, wrappedDek: w.wrappedDek }, [{ fieldTypeId: 1, envelope: envelopes[0]! }]);
    expect(plain).toBe('900101-1234567');
  });
});

describe('로그인 시 기기 연결', () => {
  it('이 브라우저에 키가 있으면 세션에 연결(dev 있는 새 access), 없으면 그대로', async () => {
    const api = fakeApi({
      'GET /v1/me': (_b, i) => [200, new Headers(i.headers).get('authorization') === 'Bearer d1' ? meWith({ sessionDeviceId: DEV }) : ME(T1)],
      [`POST /v1/devices/${DEV}/use`]: () => [200, { accessToken: 'd1', expiresIn: 900, deviceId: DEV }],
    });
    const none = await completeLogin(authApi, 'a1', undefined, localDeviceId);
    expect(none.token).toBe('a1');
    const { keyPair } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
    const r = await completeLogin(authApi, 'a1', undefined, localDeviceId);
    expect([r.token, r.me.security.sessionDeviceId]).toEqual(['d1', DEV]);
    expect(api.calls.filter((c) => c.key.includes('/use'))).toHaveLength(1);
  });
});

describe('재인증(step-up)', () => {
  function Probe({ onResult }: { onResult: (ok: boolean) => void }) {
    const ensure = useStepUp();
    return <button onClick={() => void ensure().then(onResult)}>민감 열기</button>;
  }
  it('5분 안이면 바로 통과, 오래되면 코드 다이얼로그 → 새 토큰, TOTP 없으면 false', async () => {
    const now = Math.floor(Date.now() / 1000);
    expect(isMfaFresh(now - 60)).toBe(true);
    expect(isMfaFresh(now - 290)).toBe(false); // 30초 여유
    const got: boolean[] = [];
    signedIn(meWith({ totpEnabled: true, mfaAt: now - 60 }));
    render(
      <StepUpProvider>
        <Probe onResult={(ok) => got.push(ok)} />
      </StepUpProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '민감 열기' }));
    await waitFor(() => expect(got).toEqual([true]));
    act(() => signedIn(meWith({ totpEnabled: true, mfaAt: now - 600 })));
    const api = fakeApi({
      'POST /v1/auth/totp/verify': () => [200, { accessToken: 'f1', expiresIn: 900 }],
      'GET /v1/me': () => [200, meWith({ totpEnabled: true, mfaAt: now })],
    });
    fireEvent.click(screen.getByRole('button', { name: '민감 열기' }));
    const dlg = await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(got).toEqual([true, true]));
    expect(dlg.isConnected).toBe(false);
    expect(api.calls[0]!.body).toEqual({ code: '123456' });
    expect(useSessionStore.getState().accessToken).toBe('f1');
    act(() => signedIn(meWith({ totpEnabled: false })));
    fireEvent.click(screen.getByRole('button', { name: '민감 열기' }));
    await waitFor(() => expect(got).toEqual([true, true, false]));
  });

  it('access 가 만료(10분)됐으면 갱신 뒤 같은 코드로 한 번 다시, 코드가 틀리면 갱신 없이 그 안내', async () => {
    const now = Math.floor(Date.now() / 1000);
    const got: boolean[] = [];
    signedIn(meWith({ totpEnabled: true, mfaAt: now - 6000 }));
    render(
      <StepUpProvider>
        <Probe onResult={(ok) => got.push(ok)} />
      </StepUpProvider>,
    );
    const bearer = (i: RequestInit) => new Headers(i.headers).get('authorization');
    let expired = 'Bearer tok'; // 이 토큰은 만료(코드를 보기 전에 401 unauthorized), 그 밖의 토큰이면 코드를 본다
    const api = fakeApi({
      'POST /v1/auth/totp/verify': (b, i) =>
        bearer(i) === expired
          ? [401, { error: { code: 'unauthorized', message: '로그인이 필요합니다.' } }]
          : (b as { code: string }).code === '123456'
            ? [200, { accessToken: 'f2', expiresIn: 900 }]
            : [401, { error: { code: 'invalid_code', message: '인증 코드가 맞지 않습니다.' } }],
      'POST /v1/auth/refresh': () => [200, { accessToken: 'r1', expiresIn: 900, userId:ME(T1).user.id, activeTenantId:T1 }],
      'GET /v1/me': () => [200, meWith({ totpEnabled: true, mfaAt: now })],
    });
    fireEvent.click(screen.getByRole('button', { name: '민감 열기' }));
    await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    await waitFor(() => expect(got).toEqual([true]));
    expect(api.calls.map((c) => c.key)).toEqual([
      'POST /v1/auth/totp/verify',
      'POST /v1/auth/refresh',
      'POST /v1/auth/totp/verify',
      'GET /v1/me',
    ]);
    expect(useSessionStore.getState().accessToken).toBe('f2');

    // 토큰은 살아 있고 코드가 틀림: 갱신하지 않고 서버 안내를 보여 준다
    expired = 'none';
    act(() => signedIn(meWith({ totpEnabled: true, mfaAt: now - 6000 })));
    api.calls.length = 0;
    fireEvent.click(screen.getByRole('button', { name: '민감 열기' }));
    await screen.findByRole('dialog', { name: '본인 확인' });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: '확인' }));
    expect(await screen.findByText('인증 코드가 맞지 않습니다.')).toBeTruthy();
    expect(api.calls.map((c) => c.key)).toEqual(['POST /v1/auth/totp/verify']);
  });
});

describe('보안 화면', () => {
  it('TOTP 등록 → 복구 코드 한 번 표시, 첫 기기 등록 → IndexedDB 저장·키 설정 확인·dev 연결', async () => {
    signedIn(ME(T1));
    let enabled = false;
    let dev: string | null = null;
    const api = fakeApi({
      'POST /v1/auth/totp/setup': () => [200, { secret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP', otpauthUri: 'otpauth://totp/x' }],
      'POST /v1/auth/totp/confirm': () => ((enabled = true), [200, { recoveryCodes: Array.from({ length: 10 }, (_, i) => `AAAA-BBB${'CDEFGHIJKL'[i]}`) }]),
      'GET /v1/me': () => [200, meWith({ totpEnabled: enabled, sessionDeviceId: dev })],
      'GET /v1/devices': () => [200, { items: [] }],
      'POST /v1/devices/first': (b) => ((dev = DEV), [201, { deviceId: DEV, accessToken: 'k1', expiresIn: 900, _pk: (b as { publicKey: string }).publicKey }]),
      'POST /v1/me/key-setup-ack': () => [200, { keySetupDoneAt: new Date().toISOString() }],
    });
    renderApp('/security');
    expect(screen.getByRole('heading', { name: '보안 설정' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '설정 시작' }));
    expect(await screen.findByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeTruthy();
    // 인증 앱은 QR 로 등록한다(키 입력은 대안)
    // 자리표시(div role=img)가 아니라 실제로 만든 이미지(data URL)여야 한다
    await waitFor(() => {
      const qr = screen.getByRole('img', { name: '인증 앱 등록용 QR 코드' });
      expect(qr.tagName).toBe('IMG');
      expect((qr as HTMLImageElement).src).toMatch(/^data:image\/png;base64,/);
    });
    fireEvent.change(screen.getByLabelText('인증 코드'), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: '등록 완료' }));
    expect((await screen.findByRole('list', { name: '복구 코드' })).children).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: '적어 두었습니다' }));
    expect(screen.queryByRole('list', { name: '복구 코드' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '이 기기를 첫 기기로 등록' }));
    await waitFor(() => expect(useSessionStore.getState().accessToken).toBe('k1'));
    expect((await keystore.load(USER))?.deviceId).toBe(DEV);
    expect(api.calls.map((c) => c.key)).toEqual(expect.arrayContaining(['POST /v1/devices/first', 'POST /v1/me/key-setup-ack']));
    const reg = api.calls.find((c) => c.key === 'POST /v1/devices/first')!;
    expect(reg.body).toMatchObject({ alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' });
    expect(Object.keys(reg.body as object).sort()).toEqual(['alg', 'label', 'platform', 'publicKey']); // 개인키는 나가지 않는다
  });

  it('다른 기기가 이미 있으면 등록 대신 승인 필요 안내', async () => {
    signedIn(ME(T1));
    fakeApi({ 'GET /v1/devices': () => [200, { items: [{ id: DEV, generation: 1, alg: 'x', platform: 'browser', label: null, status: 'active' }] }] });
    renderApp('/security');
    expect(await screen.findByText(/기존 기기의 승인이 필요합니다/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '이 기기를 첫 기기로 등록' })).toBeNull();
  });
});
