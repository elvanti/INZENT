// @vitest-environment jsdom
// D-053 T1-3(FN-057, N31 (a) B·N25 B): 키 분실 화면 — 상태별 안내, 선언 요청(최근 TOTP → 메일, "메일이 안 오면 다시 요청"),
// 유예 중 취소(TOTP, 세션 폐기 시 재로그인 안내), 파기 뒤 재시작 안내, 메일 링크 선언·취소(로그인 불필요, 토큰은 store에 없음).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { store } from '../../../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn, signedOut } from '../../app-harness';

const now = () => Math.floor(Date.now() / 1000);
const me = (sec: Partial<ReturnType<typeof ME>['security']>) => ({ ...ME(T1), security: { ...ME(T1).security, ...sec } });
const status = (s: string, extra: object = {}) => ({
  generation: 1,
  status: s,
  declaredAt: null,
  cooldownUntil: null,
  shreddedAt: null,
  ...extra,
});
const TOKEN = 'tok_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghij123';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('키 분실(로그인)', () => {
  it('정상: 최근 TOTP로 선언 메일 요청 → 메일 안내("오지 않으면 다시 요청"), 아직 선언 아님', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now() }));
    const api = fakeApi({
      'GET /v1/key-loss': () => [200, status('active')],
      'POST /v1/key-loss/request': () => [202, { expiresAt: new Date(Date.now() + 1_800_000).toISOString() }],
    });
    renderApp('/security/key-loss');
    expect(await screen.findByText('정상')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '분실 선언 메일 받기' }));
    expect(await screen.findByText(/메일이 오지 않으면 스팸함을 확인한 뒤 다시 요청해 주세요/)).toBeTruthy();
    expect(api.calls.filter((c) => c.key === 'POST /v1/key-loss/request')).toHaveLength(1);
    expect(Object.keys(store.getState().api.mutations)).toEqual([]);
  });

  it('TOTP 미등록이면 선언 대신 2단계 인증 등록 유도(N25 B, 비밀번호로 대신하지 않음)', async () => {
    signedIn(me({ totpEnabled: false }));
    fakeApi({ 'GET /v1/key-loss': () => [200, status('active')] });
    renderApp('/security/key-loss');
    expect(await screen.findByRole('link', { name: '보안 설정에서 2단계 인증 등록하기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '분실 선언 메일 받기' })).toBeNull();
  });

  it('유예 중: 기한·막히는 일 안내, TOTP로 취소, 세션이 끊겼으면 재로그인·메일 취소 링크 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now() }));
    let st = status('loss_pending', { declaredAt: '2026-11-22T01:00:00Z', cooldownUntil: '2026-11-23T01:00:00Z' });
    const api = fakeApi({
      'GET /v1/key-loss': () => [200, st],
      'POST /v1/key-loss/cancel': () => ((st = status('active')), [200, { status: 'active' }]),
    });
    renderApp('/security/key-loss');
    expect(await screen.findByText(/기기 추가가 막힙니다/)).toBeTruthy();
    expect(screen.getByText(/다시 로그인\(2단계 인증\)한 뒤 취소하거나, 선언 때 받은 메일의 취소 링크/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '분실 선언 취소' }));
    expect(await screen.findByText(/분실 선언을 취소했습니다/)).toBeTruthy();
    expect(await screen.findByText('정상')).toBeTruthy(); // 태그 무효화로 상태를 다시 받는다
    expect(api.calls.filter((c) => c.key === 'GET /v1/key-loss').length).toBeGreaterThanOrEqual(2);
  });

  it('유예가 끝나 취소할 수 없으면 서버 코드에 맞는 안내', async () => {
    signedIn(me({ totpEnabled: true, mfaAt: now() }));
    fakeApi({
      'GET /v1/key-loss': () => [200, status('loss_pending', { cooldownUntil: '2026-11-23T01:00:00Z' })],
      'POST /v1/key-loss/cancel': () => [409, { error: { code: 'key_loss_not_pending', message: 'x' } }],
    });
    renderApp('/security/key-loss');
    fireEvent.click(await screen.findByRole('button', { name: '분실 선언 취소' }));
    expect(await screen.findByText(/유예가 끝나 파기가 시작됐습니다/)).toBeTruthy();
  });

  it('파기 뒤: 새 키로 다시 시작(보안 설정, 2단계 인증) 안내', async () => {
    signedIn(me({ totpEnabled: true }));
    fakeApi({ 'GET /v1/key-loss': () => [200, status('shredded', { shreddedAt: '2026-11-23T02:00:00Z' })] });
    renderApp('/security/key-loss');
    expect(await screen.findByText(/이 기기를 새 키로 등록해\s*다시 시작하세요/)).toBeTruthy();
    expect(screen.getByText(/다시\s*서명을 받아야 합니다/)).toBeTruthy();
  });
});

describe('메일 링크(로그인 불필요)', () => {
  it('선언 링크: 버튼을 눌러야 선언(자동 제출 없음), 토큰은 본문으로만·store에 없음', async () => {
    signedOut();
    const api = fakeApi({
      'POST /v1/key-loss/declare': () => [200, { status: 'loss_pending', cooldownUntil: '2026-11-23T01:00:00Z' }],
    });
    renderApp(`/key-loss/declare#token=${TOKEN}`);
    expect(await screen.findByRole('heading', { name: '키 분실 선언' })).toBeTruthy();
    expect(api.calls).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: '분실 선언 확정' }));
    expect(await screen.findByText(/분실을 선언했습니다/)).toBeTruthy();
    expect(api.calls[0]).toMatchObject({ key: 'POST /v1/key-loss/declare', body: { token: TOKEN } });
    expect(JSON.stringify(store.getState())).not.toContain(TOKEN);
  });

  it('만료·사용된 링크는 다시 요청 안내, 토큰 없는 링크는 오류', async () => {
    signedOut();
    fakeApi({ 'POST /v1/key-loss/declare': () => [400, { error: { code: 'key_loss_link_invalid', message: 'x' } }] });
    renderApp(`/key-loss/declare#token=${TOKEN}`);
    fireEvent.click(await screen.findByRole('button', { name: '분실 선언 확정' }));
    expect(await screen.findByText(/링크가 만료됐거나 이미 사용됐습니다/)).toBeTruthy();
    cleanup();
    renderApp('/key-loss/cancel');
    expect(await screen.findByText(/링크가 올바르지 않습니다/)).toBeTruthy();
  });

  it('취소 링크로 취소', async () => {
    signedOut();
    const api = fakeApi({ 'POST /v1/key-loss/cancel-by-token': () => [200, { status: 'active' }] });
    renderApp(`/key-loss/cancel#token=${TOKEN}`);
    fireEvent.click(await screen.findByRole('button', { name: '분실 선언 취소' }));
    expect(await screen.findByText(/분실 선언을 취소했습니다/)).toBeTruthy();
    expect(api.calls[0]!.body).toEqual({ token: TOKEN });
    expect(JSON.stringify(store.getState())).not.toContain(TOKEN);
  });
});
