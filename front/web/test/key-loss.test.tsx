// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { keystore } from '../src/platform/keystore';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// 기기 분실 선언(0076): 보안 설정의 요청·유예 안내·취소, 메일 링크 화면(선언·취소)
const DEV = '44444444-4444-4444-8444-444444444444';
const TOKEN = 'A'.repeat(43);
const devices = { items: [{ id: DEV, generation: 1, alg: 'x', platform: 'browser', label: null, status: 'active' }] };
const fresh = () => signedIn({ ...ME(T1), security: { ...ME(T1).security, totpEnabled: true, mfaAt: Math.floor(Date.now() / 1000) } });
const hours = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('보안 설정의 분실 선언', () => {
  it('기기가 다른 곳에만 있으면 승인 안내와 함께 분실 선언 메일을 요청할 수 있다', async () => {
    fresh();
    const api = fakeApi({
      'GET /v1/devices': () => [200, devices],
      'GET /v1/devices/loss': () => [200, { status: 'active', declaredAt: null, cooldownUntil: null }],
      'POST /v1/devices/loss/request': () => [202, { expiresAt: hours(0.5) }],
    });
    renderApp('/security');
    expect(await screen.findByText(/기존 기기의 승인이 필요합니다/)).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: '분실 선언 메일 받기' }));
    expect(await screen.findByText(/확인 링크를 보냈습니다/)).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/devices/loss/request')).toHaveLength(1);
  });

  it('유예 중이면 승인 안내 대신 유예 끝 시각과 취소 버튼을 보인다', async () => {
    fresh();
    let status = 'loss_pending';
    const api = fakeApi({
      'GET /v1/devices': () => [200, devices],
      'GET /v1/devices/loss': () => [
        200,
        { status, declaredAt: hours(-1), cooldownUntil: status === 'active' ? null : hours(23) },
      ],
      'POST /v1/devices/loss/cancel': () => ((status = 'active'), [204, null]),
    });
    renderApp('/security');
    expect(await screen.findByText(/분실 선언 유예 중입니다/)).toBeTruthy();
    expect(screen.queryByText(/기존 기기의 승인이 필요합니다/)).toBeNull();
    expect(screen.queryByRole('button', { name: '이 기기를 첫 기기로 등록' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '분실 선언 취소' }));
    expect(await screen.findByRole('button', { name: '분실 선언 메일 받기' })).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/devices/loss/cancel')).toHaveLength(1);
  });

  it('유예가 끝났으면 이 기기를 첫 기기로 등록할 수 있다', async () => {
    fresh();
    fakeApi({
      'GET /v1/devices': () => [200, devices],
      'GET /v1/devices/loss': () => [200, { status: 'loss_pending', declaredAt: hours(-25), cooldownUntil: hours(-1) }],
    });
    renderApp('/security');
    expect(await screen.findByRole('button', { name: '이 기기를 첫 기기로 등록' })).toBeTruthy();
    expect(screen.getByText(/유예가 끝났습니다/)).toBeTruthy();
  });
});

describe('이 브라우저에 예전 기기 키가 남아 있을 때', () => {
  const USER = '33333333-3333-4333-8333-333333333333';
  const withOldKey = async () => {
    const { keyPair } = await keystore.generate();
    await keystore.save({ userId: USER, deviceId: DEV, alg: 'hpke-p256-sha256-aes256gcm', keyPair });
  };
  afterEach(async () => {
    await keystore.forget(USER);
  });

  it('유예 중이면 막혀 있는 \'이 기기 연결\' 안내를 숨긴다', async () => {
    await withOldKey();
    fresh();
    fakeApi({
      'GET /v1/devices': () => [200, devices],
      'GET /v1/devices/loss': () => [200, { status: 'loss_pending', declaredAt: hours(-1), cooldownUntil: hours(23) }],
    });
    renderApp('/security');
    expect(await screen.findByText(/분실 선언 유예 중입니다/)).toBeTruthy();
    await screen.findByText('등록 필요'); // 기기 상태까지 불러온 뒤
    expect(screen.queryByText(/이 세션에 연결되지 않았습니다/)).toBeNull();
  });

  it('유예가 끝났으면 연결 대신 첫 기기 등록을 보인다', async () => {
    await withOldKey();
    fresh();
    fakeApi({
      'GET /v1/devices': () => [200, devices],
      'GET /v1/devices/loss': () => [200, { status: 'loss_pending', declaredAt: hours(-25), cooldownUntil: hours(-1) }],
    });
    renderApp('/security');
    expect(await screen.findByRole('button', { name: '이 기기를 첫 기기로 등록' })).toBeTruthy();
    expect(screen.queryByText(/이 세션에 연결되지 않았습니다/)).toBeNull();
  });
});

describe('메일 링크 화면', () => {
  it('선언 링크는 여는 것만으로 보내지 않고, 버튼을 누르면 토큰을 보내 유예 끝 시각을 알린다', async () => {
    signedIn();
    const api = fakeApi({ 'POST /v1/auth/key-loss/declare': () => [200, { cooldownUntil: '2026-12-15T11:10:00Z' }] });
    renderApp(`/key-loss#token=${TOKEN}`);
    const btn = await screen.findByRole('button', { name: '분실 선언하기' });
    expect(api.calls).toHaveLength(0);
    fireEvent.click(btn);
    expect(await screen.findByText(/12월 15일 오후 8:10 이후/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/auth/key-loss/declare')!.body).toEqual({ token: TOKEN });
  });

  it('취소 링크를 누르면 취소한다', async () => {
    signedIn();
    fakeApi({ 'POST /v1/auth/key-loss/cancel': () => [204, null] });
    renderApp(`/key-loss/cancel#token=${TOKEN}`);
    fireEvent.click(await screen.findByRole('button', { name: '분실 선언 취소하기' }));
    expect(await screen.findByText(/분실 선언을 취소했습니다/)).toBeTruthy();
  });

  it('만료된 링크는 서버 문구를, 토큰 없는 주소는 안내를 보인다', async () => {
    signedIn();
    fakeApi({
      'POST /v1/auth/key-loss/cancel': () => [400, { error: { code: 'key_loss_invalid', message: '링크가 만료되었거나 이미 사용되었습니다.' } }],
    });
    renderApp(`/key-loss/cancel#token=${TOKEN}`);
    fireEvent.click(await screen.findByRole('button', { name: '분실 선언 취소하기' }));
    expect(await screen.findByText('링크가 만료되었거나 이미 사용되었습니다.')).toBeTruthy();
    cleanup();
    renderApp('/key-loss');
    await waitFor(() => expect(screen.getByText(/링크가 올바르지 않습니다/)).toBeTruthy());
  });
});
