// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// TASK-016(웹): 조직 관리 — 소유자·관리자만, 역할 변경(소유자·본인 제외, 관리자는 설계사↔보조자만), 초대, 보조자 배정·해제
const U = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${String(n).repeat(12)}`;
const ME_ID = '33333333-3333-4333-8333-333333333333';
const members = [
  { userId: ME_ID, name: '김소유', email: 'o@x.com', role: 'owner', status: 'active' },
  { userId: U(5), name: '박설계', email: 'p@x.com', role: 'planner', status: 'active' },
  { userId: U(6), name: '이보조', email: 'a@x.com', role: 'assistant', status: 'active' },
];
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const as = (role: 'owner' | 'admin' | 'planner') => signedIn(ME(T1, [{ tenantId: T1, tenantName: '지점', kind: 'org', role }]));

describe('/organization', () => {
  it('설계사에게는 안내만', () => {
    as('planner');
    renderApp('/organization');
    expect(screen.getByText('조직 관리는 소유자와 관리자만 할 수 있습니다.')).toBeTruthy();
  });

  it('소유자: 역할 변경(본인 행은 배지), 초대, 보조자 배정·해제', async () => {
    as('owner');
    let items: object[] = [];
    const api = fakeApi({
      'GET /v1/tenant/members': () => [200, { members }],
      [`PATCH /v1/tenant/members/${U(5)}`]: (b) => [200, { userId: U(5), ...(b as object) }],
      'POST /v1/tenant/invitations': () => [201, { invitationId: U(7), expiresAt: '2026-11-26T00:00:00Z', mailSent: true }],
      'GET /v1/tenant/assistant-assignments': () => [200, { items }],
      'POST /v1/tenant/assistant-assignments': (b) => ((items = [{ ...(b as object), createdAt: 'x', revokedAt: null }]), [201, b]),
      'POST /v1/tenant/assistant-assignments/revoke': () => ((items = []), [204, null]),
    });
    renderApp('/organization');
    expect(await screen.findByText('김소유')).toBeTruthy();
    expect(screen.queryByLabelText(/^김소유 역할/)).toBeNull();
    fireEvent.change(screen.getByLabelText(/^박설계 역할/), { target: { value: 'admin' } });
    await waitFor(() => expect(api.calls.find((c) => c.key.startsWith('PATCH'))?.body).toEqual({ role: 'admin' }));
    fireEvent.change(screen.getByLabelText(/^이메일/), { target: { value: 'new@x.com' } });
    fireEvent.change(screen.getByLabelText(/^역할/), { target: { value: 'assistant' } });
    fireEvent.click(screen.getByRole('button', { name: '초대 보내기' }));
    expect(await screen.findByText(/초대 메일을 보냈습니다/)).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/tenant/invitations')!.body).toEqual({ email: 'new@x.com', role: 'assistant' });
    fireEvent.change(screen.getByRole('combobox', { name: '보조자' }), { target: { value: U(6) } });
    fireEvent.change(screen.getByRole('combobox', { name: '설계사' }), { target: { value: U(5) } });
    fireEvent.click(screen.getByRole('button', { name: '배정' }));
    expect(await screen.findByText('이보조 → 박설계')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '해제' }));
    await waitFor(() => expect(screen.queryByText('이보조 → 박설계')).toBeNull());
  });

  it('쿠폰 나눠 주기: 공용분과 구성원 몫을 보이고, 고른 사람에게 장수만큼 보낸다', async () => {
    as('owner');
    let pool = 10;
    let planner = 0;
    const api = fakeApi({
      'GET /v1/tenant/members': () => [200, { members }],
      'GET /v1/tenant/assistant-assignments': () => [200, { items: [] }],
      'GET /v1/coupons': () => [
        200,
        {
          balance: 0,
          reserved: 0,
          pool,
          members: [
            { userId: ME_ID, name: '김소유', role: 'owner', balance: 0 },
            { userId: U(5), name: '박설계', role: 'planner', balance: planner },
          ],
        },
      ],
      'POST /v1/coupons/distribute': (b) => {
        const q = (b as { quantity: number }).quantity;
        pool -= q;
        planner += q;
        return [200, { pool }];
      },
    });
    renderApp('/organization');
    expect(await screen.findByText('10장')).toBeTruthy();
    const list = screen.getByRole('list', { name: '구성원 쿠폰' });
    expect(list.textContent).toContain('박설계');
    const give = screen.getByRole('button', { name: '나눠 주기' }) as HTMLButtonElement;
    expect(give.disabled).toBe(true);
    fireEvent.change(screen.getByRole('combobox', { name: '받을 사람' }), { target: { value: U(5) } });
    fireEvent.change(screen.getByLabelText(/^장수/), { target: { value: '11' } });
    expect(give.disabled).toBe(true); // 공용분보다 많으면 못 보낸다
    fireEvent.change(screen.getByLabelText(/^장수/), { target: { value: '3' } });
    fireEvent.click(give);
    await waitFor(() => expect(api.calls.find((c) => c.key === 'POST /v1/coupons/distribute')?.body).toEqual({ userId: U(5), quantity: 3 }));
    expect(await screen.findByText('7장')).toBeTruthy();
    expect(screen.getByRole('list', { name: '구성원 쿠폰' }).textContent).toContain('3장');
  });

  it('관리자는 관리자 역할을 주거나 초대할 수 없다(선택지에 없음)', async () => {
    as('admin');
    fakeApi({ 'GET /v1/tenant/members': () => [200, { members }], 'GET /v1/tenant/assistant-assignments': () => [200, { items: [] }] });
    renderApp('/organization');
    const sel = (await screen.findByLabelText(/^박설계 역할/)) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(['', 'planner', 'assistant']);
    expect([...(screen.getByLabelText(/^역할/) as HTMLSelectElement).options].map((o) => o.value)).toEqual(['', 'planner', 'assistant']);
  });

  it('역할 선택지는 shared canChangeMemberRole을 따른다: 관리자는 소유자·관리자 행을 못 바꾸고, 소유자는 소유자 행만 못 바꾼다(R03a)', async () => {
    const list = [
      { userId: ME_ID, name: '나', email: 'me@x.com', role: 'admin', status: 'active' },
      { userId: U(4), name: '최소유', email: 'o2@x.com', role: 'owner', status: 'active' },
      { userId: U(8), name: '정관리', email: 'a2@x.com', role: 'admin', status: 'active' },
      { userId: U(5), name: '박설계', email: 'p@x.com', role: 'planner', status: 'active' },
    ];
    const routes = {
      'GET /v1/tenant/members': (): [number, unknown] => [200, { members: list }],
      'GET /v1/tenant/assistant-assignments': (): [number, unknown] => [200, { items: [] }],
    };
    as('admin');
    fakeApi(routes);
    renderApp('/organization');
    expect(await screen.findByLabelText(/^박설계 역할/)).toBeTruthy();
    for (const n of ['나', '최소유', '정관리']) expect(screen.queryByLabelText(new RegExp(`^${n} 역할`))).toBeNull();
    cleanup();
    as('owner');
    fakeApi(routes);
    renderApp('/organization');
    const sel = (await screen.findByLabelText(/^정관리 역할/)) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(['', 'admin', 'planner', 'assistant']);
    expect(screen.queryByLabelText(/^최소유 역할/)).toBeNull();
    expect(screen.queryByLabelText(/^나 역할/)).toBeNull();
  });
});
