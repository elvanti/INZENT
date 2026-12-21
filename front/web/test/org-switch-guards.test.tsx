// @vitest-environment jsdom
// 조직을 바꾸는 사이 끝난 비동기 작업이 새 조직 토큰으로 저장되지 않는다(프로필 사진·알림 구독·파일 첨부), 증권 크기 상한
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, T2, fakeApi, renderApp, signedIn } from './app-harness';
import * as photos from '../src/features/profile/browser';
import { attachCertificate } from '../src/features/customers/flows';
import { uploadAttachment } from '../src/features/claims/flows';
import type { ClaimDetail } from '../src/features/claims/model/types';
import { store } from '../src/state/store';
import { sessionActions } from '../src/state/sessionSlice';

configure({ asyncUtilTimeout: 8000 });
vi.setConfig({ testTimeout: 40000 });
const PUBLIC_KEY = Buffer.alloc(65, 4).toString('base64url');
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';
const KEYS = { p256dh: 'B' + 'x'.repeat(86), auth: 'a'.repeat(22) };
const base = {
  'GET /v1/schedule/sources?from=2026-11-14&to=2027-01-13': () =>
    [200, { customers: [], policies: [], consultations: [] }] as [number, unknown],
  'GET /v1/performance?month=2026-12': () =>
    [200, { members: [], teams: [], assignedPlannerIds: [], contracts: [], targets: [], team: null }] as [
      number,
      unknown,
    ],
  'GET /v1/me/push': () => [200, { available: true, publicKey: PUBLIC_KEY }] as [number, unknown],
};

/** 브라우저 푸시(서비스 워커·PushManager·Notification) 가짜 */
function fakeBrowser(
  o: { permission?: NotificationPermission; grant?: NotificationPermission; subscribed?: boolean } = {},
) {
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
  const N = {
    permission: o.permission ?? 'default',
    requestPermission: vi.fn(async () => (N.permission = o.grant ?? 'granted')),
  };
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
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

it('조직 A에서 고른 사진을 줄이는 중 조직 B로 옮기면 저장하지 않는다', async () => {
  const me = (tenant: string) =>
    ME(tenant, [
      { tenantId: T1, tenantName: '가상조직 A', kind: 'org', role: 'planner' },
      { tenantId: T2, tenantName: '가상조직 B', kind: 'org', role: 'planner' },
    ]);
  signedIn(me(T1));
  const path = 'PUT /v1/me/planner-profile/photo';
  let resume!: () => void;
  const delayed = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const shrink = vi.spyOn(photos, 'shrinkPhoto').mockImplementation(async () => {
    await delayed;
    return { mime: 'image/jpeg', data: '/9j/2Q==' };
  });
  const api = fakeApi({
    'GET /v1/me/planner-profile': () => [
      200,
      {
        name: '가상설계사',
        email: 'test@example.invalid',
        orgName: '가상조직 A',
        teamName: null,
        title: null,
        phone: null,
        fax: null,
        officeAddress: null,
        intro: null,
        specialties: [],
        careers: [],
        photo: null,
        cardSlug: null,
        insurerCodes: [],
      },
    ],
    'POST /v1/me/active-tenant': (b) => {
      expect(b).toEqual({ tenantId: T2 });
      return [200, { accessToken: 'token-B', expiresIn: 900 }];
    },
    'GET /v1/me': () => [200, me(T2)],
    'GET /v1/schedule/sources?from=2026-11-14&to=2027-01-13': () => [
      200,
      { customers: [], policies: [], consultations: [] },
    ],
    'GET /v1/performance?month=2026-12': () => [
      200,
      { members: [], teams: [], assignedPlannerIds: [], contracts: [], targets: [], team: null },
    ],
    [path]: () => [204, null],
  });
  renderApp('/my?tab=profile');
  const upload = await screen.findByLabelText('프로필 사진 올리기');
  fireEvent.change(upload, { target: { files: [new File(['test'], 'org-A.jpg', { type: 'image/jpeg' })] } });
  expect(shrink).toHaveBeenCalledOnce();
  // 조직 바꾸기는 오른쪽 위 프로필 메뉴 안에 있다
  fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }));
  fireEvent.click(screen.getAllByRole('button', { name: '조직 바꾸기' })[0]!);
  fireEvent.click(await screen.findByRole('button', { name: /가상조직 B/ }));
  await waitFor(() => expect(store.getState().session.me?.activeTenantId).toBe(T2));
  expect(upload.isConnected).toBe(false);
  expect(api.calls.filter((c) => c.key === path)).toHaveLength(0);
  await act(async () => {
    resume();
    await delayed;
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(api.calls.filter((c) => c.key === path)).toHaveLength(0);
});

it('기기 구독 대기 중 활성 조직을 바꾸면 이전 조직에서 시작한 등록을 새 조직 토큰으로 보내지 않는다', async () => {
  const memberships = [
    { tenantId: T1, tenantName: '가상 조직 가', kind: 'personal', role: 'planner' },
    { tenantId: T2, tenantName: '가상 조직 나', kind: 'org', role: 'planner' },
  ] as const;
  store.dispatch(sessionActions.setSession({ accessToken: 'tenant-one', me: ME(T1, [...memberships]) }));
  const b = fakeBrowser({ permission: 'granted' });
  let done!: () => void;
  const gate = new Promise<void>((r) => (done = r));
  const orig = b.pushManager.subscribe.getMockImplementation()!;
  b.pushManager.subscribe.mockImplementationOnce(async () => {
    await gate;
    return orig();
  });
  const api = fakeApi({
    ...base,
    'GET /v1/me/join-requests': () => [200, { requests: [] }],
    'POST /v1/me/active-tenant': (body) => [
      200,
      { accessToken: (body as { tenantId: string }).tenantId === T2 ? 'tenant-two' : 'tenant-one', expiresIn: 900 },
    ],
    'GET /v1/me': (_, init) => [
      200,
      ME(new Headers(init.headers).get('authorization') === 'Bearer tenant-two' ? T2 : T1, [...memberships]),
    ],
    'POST /v1/me/push/subscriptions/check': () => [200, { registered: false }],
    'PUT /v1/me/push/subscriptions': () => [204, null],
  });
  renderApp('/my?tab=schedule');
  fireEvent.click(await screen.findByRole('button', { name: '이 기기에서 알림 켜기' }));
  await waitFor(() => expect(b.pushManager.subscribe).toHaveBeenCalledOnce());
  fireEvent.click(await screen.findByRole('button', { name: /계정 메뉴/ }));
  fireEvent.click(await screen.findByRole('button', { name: '조직 바꾸기' }));
  fireEvent.click(await screen.findByRole('button', { name: '가상 조직 나 · 설계사' }));
  await waitFor(() => expect(store.getState().session.me?.activeTenantId).toBe(T2));
  await act(async () => {
    done();
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(api.calls.filter((c) => c.key === 'PUT /v1/me/push/subscriptions')).toEqual([]);
});

const POLICY = { id: '33333333-3333-4333-8333-333333333333', version: 1 };
const OWNER = ME(T1).user.id;

it('증권 파일을 읽는 중 조직을 바꾸면 새 조직에 파일을 등록하지 않는다', async () => {
  signedIn(ME(T1, [
    { tenantId: T1, tenantName: '가상 조직 가', kind: 'org', role: 'planner' },
    { tenantId: T2, tenantName: '가상 조직 나', kind: 'org', role: 'planner' },
  ]));
  const api = fakeApi({});
  const file = new File([new Uint8Array([37, 80, 68, 70, 45])], '가상.pdf', { type: 'application/pdf' });
  const read = file.arrayBuffer.bind(file);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  vi.spyOn(file, 'arrayBuffer').mockImplementation(async () => {
    await gate;
    return read();
  });
  const work = store.dispatch(attachCertificate(POLICY, OWNER, file));
  await waitFor(() => expect(file.arrayBuffer).toHaveBeenCalled());
  store.dispatch(sessionActions.setSession({ accessToken: 'tenant-two', me: ME(T2, store.getState().session.me!.memberships) }));
  release();
  await expect(work).rejects.toThrow(/조직이 변경/);
  expect(api.calls).toEqual([]);
});

it('증권은 원본 20MB까지 올린다(1바이트 작은 파일을 크기로 막지 않는다), 넘으면 막는다', async () => {
  signedIn();
  const api = fakeApi({});
  const big = (n: number) => new File([new Uint8Array(n)], '가상.pdf', { type: 'application/pdf' });
  const under = store.dispatch(attachCertificate(POLICY, OWNER, big(20 * 1024 * 1024 - 1)));
  await expect(under).rejects.not.toThrow(/20MB/);
  expect(api.calls.length).toBeGreaterThan(0); // 크기 검사를 지나 서버(기기 키 조회)까지 갔다
  api.calls.length = 0;
  await expect(store.dispatch(attachCertificate(POLICY, OWNER, big(20 * 1024 * 1024 + 1)))).rejects.toThrow(/20MB/);
  expect(api.calls).toEqual([]);
});

it('청구 첨부를 읽는 중 조직을 바꾸면 새 조직에 파일을 등록하지 않는다', async () => {
  signedIn(ME(T1, [
    { tenantId: T1, tenantName: '가상 조직 가', kind: 'org', role: 'planner' },
    { tenantId: T2, tenantName: '가상 조직 나', kind: 'org', role: 'planner' },
  ]));
  const api = fakeApi({});
  const file = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 8, 7, 6])], '가상.png', { type: 'image/png' });
  const read = file.arrayBuffer.bind(file);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  vi.spyOn(file, 'arrayBuffer').mockImplementation(async () => {
    await gate;
    return read();
  });
  const claim = { id: '44444444-4444-4444-8444-444444444444', ownerUserId: OWNER } as ClaimDetail;
  const work = store.dispatch(uploadAttachment(claim, file, 'document', 'original'));
  await waitFor(() => expect(file.arrayBuffer).toHaveBeenCalled());
  store.dispatch(sessionActions.setSession({ accessToken: 'tenant-two', me: ME(T2, store.getState().session.me!.memberships) }));
  release();
  await expect(work).rejects.toThrow(/조직이 변경/);
  expect(api.calls).toEqual([]);
});
