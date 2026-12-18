// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// 내 페이지 > 일정 > 상담 알림(웹 푸시 0080): 이 기기에서 켜기(권한 → 구독 → 서버 등록)·시험·끄기
const planner = () => signedIn(ME(T1, [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'planner' }]));
const PUBLIC_KEY = Buffer.alloc(65, 4).toString('base64url');
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const KEYS = { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) };
const base = {
  'GET /v1/schedule/sources?from=2026-11-14&to=2027-01-13': () => [200, { customers: [], policies: [], consultations: [] }] as [number, unknown],
  'GET /v1/performance?month=2026-12': () =>
    [200, { members: [], teams: [], assignedPlannerIds: [], contracts: [], targets: [], team: null }] as [number, unknown],
  'GET /v1/me/push': () => [200, { available: true, publicKey: PUBLIC_KEY }] as [number, unknown],
};

/** 브라우저 푸시(서비스 워커·PushManager·Notification) 가짜 */
function fakeBrowser(o: { permission?: NotificationPermission; grant?: NotificationPermission; subscribed?: boolean } = {}) {
  let sub: object | null = null;
  const make = () => ({
    endpoint: ENDPOINT,
    options: { applicationServerKey: Uint8Array.from(Buffer.from(PUBLIC_KEY, 'base64url')).buffer },
    toJSON: () => ({ endpoint: ENDPOINT, keys: KEYS }),
    unsubscribe: vi.fn(async () => ((sub = null), true)),
  });
  if (o.subscribed) sub = make();
  const pushManager = {
    getSubscription: vi.fn(async () => sub),
    subscribe: vi.fn(async () => (sub = make())),
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: async () => ({ pushManager }) },
  });
  const N = { permission: o.permission ?? 'default', requestPermission: vi.fn(async () => (N.permission = o.grant ?? 'granted')) };
  vi.stubGlobal('Notification', N);
  vi.stubGlobal('PushManager', class {});
  return { pushManager, N };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('상담 알림(웹 푸시)', () => {
  it('켜기: 권한을 묻고 구독해 서버에 등록하고, 시험 알림·끄기를 할 수 있다', async () => {
    planner();
    const b = fakeBrowser();
    const api = fakeApi({
      ...base,
      'PUT /v1/me/push/subscriptions': () => [204, null],
      'POST /v1/me/push/test': () => [200, { sent: 1, failed: 0 }],
      'DELETE /v1/me/push/subscriptions': () => [204, null],
    });
    renderApp('/my?tab=schedule');
    expect(await screen.findByText(/알림에는 고객 이름이 나오지 않습니다/)).toBeTruthy();
    expect(b.N.requestPermission).not.toHaveBeenCalled(); // 누르기 전에는 묻지 않는다
    fireEvent.click(screen.getByRole('button', { name: '이 기기에서 알림 켜기' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === 'PUT /v1/me/push/subscriptions')?.body).toEqual({ endpoint: ENDPOINT, ...KEYS }));
    expect(b.pushManager.subscribe).toHaveBeenCalledWith(expect.objectContaining({ userVisibleOnly: true }));
    expect(await screen.findByText('이 기기에서 상담 알림을 받습니다.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '시험 알림 보내기' }));
    expect(await screen.findByText(/시험 알림을 보냈습니다/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/me/push/test')?.body).toEqual({ endpoint: ENDPOINT, ...KEYS });

    fireEvent.click(screen.getByRole('button', { name: '이 기기 알림 끄기' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === 'DELETE /v1/me/push/subscriptions')?.body).toEqual({ endpoint: ENDPOINT }));
    expect(await screen.findByRole('button', { name: '이 기기에서 알림 켜기' })).toBeTruthy();
  });

  it.each([true, false])('시험 실패 후 서버 등록 상태를 반영한다: %s', async (registered) => {
    planner();
    fakeBrowser({ permission: 'granted', subscribed: true });
    let tested = false;
    fakeApi({
      ...base,
      'POST /v1/me/push/subscriptions/check': () => [200, { registered: !tested || registered }],
      'POST /v1/me/push/test': () => {
        tested = true;
        return [200, { sent: 0, failed: 1 }];
      },
    });
    renderApp('/my?tab=schedule');
    fireEvent.click(await screen.findByRole('button', { name: '시험 알림 보내기' }));
    await screen.findByText(registered ? /시험 알림을 보내지 못했습니다/ : '알림을 다시 켜 주세요.');
    const name = registered ? '시험 알림 보내기' : '이 기기에서 알림 켜기';
    expect(screen.getByRole('button', { name })).toBeTruthy();
  });

  it('이미 구독한 기기는 켜진 상태로 보인다', async () => {
    planner();
    fakeBrowser({ permission: 'granted', subscribed: true });
    fakeApi({ ...base, 'POST /v1/me/push/subscriptions/check': () => [200, { registered: true }] });
    renderApp('/my?tab=schedule');
    expect(await screen.findByRole('button', { name: '시험 알림 보내기' })).toBeTruthy();
  });

  it('권한을 거절하면 서버에 등록하지 않고 설정에서 허용하라고 알린다', async () => {
    planner();
    fakeBrowser({ grant: 'denied' });
    const api = fakeApi(base);
    renderApp('/my?tab=schedule');
    fireEvent.click(await screen.findByRole('button', { name: '이 기기에서 알림 켜기' }));
    expect(await screen.findByText(/알림이 허용되지 않았습니다/)).toBeTruthy();
    expect(screen.getByText(/브라우저 설정에서 막혀 있습니다/)).toBeTruthy();
    expect(api.calls.some((c) => c.key.startsWith('PUT /v1/me/push'))).toBe(false);
  });

  it('푸시를 못 받는 브라우저는 안내만, 서버에 알림 키가 없으면 패널이 없다', async () => {
    planner();
    fakeApi(base);
    renderApp('/my?tab=schedule');
    expect(await screen.findByText('이 브라우저에서는 알림을 받을 수 없습니다.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /알림 켜기/ })).toBeNull();
    cleanup();
    fakeBrowser();
    fakeApi({ ...base, 'GET /v1/me/push': () => [200, { available: false, publicKey: null }] });
    renderApp('/my?tab=schedule');
    expect(await screen.findByRole('tab', { name: '일정' })).toBeTruthy();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('상담 알림')).toBeNull();
  });
});

it('브라우저 구독만 만들어진 뒤 서버 등록이 실패하면 재진입해도 등록 완료로 보이지 않는다', async () => {
  planner();
  fakeBrowser();
  const api = fakeApi({
    ...base,
    'POST /v1/me/push/subscriptions/check': () => [200, { registered: false }],
    'PUT /v1/me/push/subscriptions': () => [503, { error: { code: 'push_unavailable', message: '구독 등록 실패' } }],
  });
  renderApp('/my?tab=schedule');
  fireEvent.click(await screen.findByRole('button', { name: '이 기기에서 알림 켜기' }));
  await screen.findByText(/구독 등록 실패/);
  expect(api.calls.filter((r) => r.key === 'PUT /v1/me/push/subscriptions')).toHaveLength(1);
  cleanup();
  renderApp('/my?tab=schedule');
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: '시험 알림 보내기' }) ||
        screen.queryByRole('button', { name: '이 기기에서 알림 켜기' }),
    ).toBeTruthy(),
  );
  const shown = Boolean(screen.queryByRole('button', { name: '시험 알림 보내기' }));
  expect(shown).toBe(false);
  expect(api.calls.find((c) => c.key === 'POST /v1/me/push/subscriptions/check')?.body).toEqual({
    endpoint: ENDPOINT,
    ...KEYS,
  });
});

it('서버 공개키가 바뀌어 예전 구독이 남은 브라우저는 재등록 안내를 받는다', async () => {
  planner();
  fakeBrowser({ permission: 'granted', subscribed: true });
  const rotated = Buffer.alloc(65, 5);
  rotated[0] = 4;
  fakeApi({ ...base, 'GET /v1/me/push': () => [200, { available: true, publicKey: rotated.toString('base64url') }] });
  renderApp('/my?tab=schedule');
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: '시험 알림 보내기' }) ||
        screen.queryByRole('button', { name: '이 기기에서 알림 켜기' }),
    ).toBeTruthy(),
  );
  expect(Boolean(screen.queryByRole('button', { name: '시험 알림 보내기' }))).toBe(false);
});
