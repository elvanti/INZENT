// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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
const TEAM = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const LEAD = U(4);
const CHART = {
  teams: [{ id: TEAM, name: '1팀', description: null, leaderUserId: LEAD }],
  members: [
    { userId: ME_ID, name: '김소유', role: 'owner', teamId: null, parentUserId: null },
    { userId: LEAD, name: '이팀장', role: 'team_lead', teamId: TEAM, parentUserId: ME_ID },
    { userId: U(5), name: '박설계', role: 'planner', teamId: TEAM, parentUserId: LEAD },
  ],
};
const as = (role: 'owner' | 'admin' | 'planner' | 'team_lead') => signedIn(ME(T1, [{ tenantId: T1, tenantName: '지점', kind: 'org', role }]));

describe('/organization', () => {
  it('설계사: 조직도·팀·조직 정보만(구성원·승인 탭 없음), 조직도 목록 보기에 배치 버튼 없음', async () => {
    as('planner');
    fakeApi({ 'GET /v1/org/chart': () => [200, CHART] });
    renderApp('/organization?tab=chart');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['조직도', '팀', '조직 정보']);
    fireEvent.change(await screen.findByLabelText(/^보기/), { target: { value: 'list' } });
    const tree = screen.getByRole('list', { name: '조직도' });
    expect(within(tree).getByText('김소유')).toBeTruthy();
    expect(within(tree).getByText('이팀장')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /배치 바꾸기/ })).toBeNull();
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
          testCharge: false,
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

  it('대표자: 승인 대기를 골라 한꺼번에 승인(신청한 팀대로), 실패한 건은 이유를 보인다', async () => {
    as('owner');
    const reqs = [
      { userId: U(7), name: '신입가', email: 'g@x.com', teamId: TEAM, parentUserId: null, requestedAt: '2026-12-09T00:00:00Z' },
      { userId: U(8), name: '신입나', email: 'n@x.com', teamId: null, parentUserId: null, requestedAt: '2026-12-09T00:00:00Z' },
    ];
    const api = fakeApi({
      'GET /v1/org/join-requests': () => [200, { requests: reqs }],
      'GET /v1/org/chart': () => [200, CHART],
      'POST /v1/org/join-requests/approve': () => [
        200,
        { results: [{ userId: U(7), ok: true }, { userId: U(8), ok: false, code: 'x', message: '이미 처리된 신청입니다.' }] },
      ],
    });
    renderApp('/organization?tab=requests');
    expect(await screen.findByText('신입가')).toBeTruthy();
    expect(screen.getByText(/1팀 · /)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: /전체 선택/ }));
    fireEvent.change(screen.getByLabelText(/^승인할 때 줄 역할/), { target: { value: 'assistant' } });
    fireEvent.click(screen.getByRole('button', { name: '선택한 2명 승인' }));
    expect(await screen.findByText(/1명 처리, 1건 실패/)).toBeTruthy();
    expect(screen.getByText('신입나: 이미 처리된 신청입니다.')).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/org/join-requests/approve')!.body).toEqual({
      items: [
        { userId: U(7), role: 'assistant', teamId: TEAM },
        { userId: U(8), role: 'assistant', teamId: null },
      ],
    });
  });

  it('팀장: 승인 탭은 있고 구성원 탭은 없다. 줄 역할은 설계사·보조자, 자기 팀으로만 들인다', async () => {
    signedIn({
      ...ME(T1, [{ tenantId: T1, tenantName: '지점', kind: 'org', role: 'team_lead' }]),
      user: { id: LEAD, email: 'l@x.com', name: '이팀장' },
    });
    const reqs = [{ userId: U(7), name: '신입가', email: 'g@x.com', teamId: TEAM, parentUserId: null, requestedAt: '2026-12-09T00:00:00Z' }];
    const api = fakeApi({
      'GET /v1/org/join-requests': () => [200, { requests: reqs }],
      'GET /v1/org/chart': () => [200, CHART],
      'POST /v1/org/join-requests/approve': () => [200, { results: [{ userId: U(7), ok: true }] }],
    });
    renderApp('/organization');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['승인 대기', '조직도', '팀', '조직 정보']);
    expect(await screen.findByText('신입가')).toBeTruthy();
    expect(await screen.findByText('내 팀(1팀)으로 들어옵니다.')).toBeTruthy();
    const roleSel = screen.getByLabelText(/^승인할 때 줄 역할/) as HTMLSelectElement;
    expect([...roleSel.options].map((o) => o.value)).toEqual(['', 'planner', 'assistant']);
    expect(screen.queryByLabelText(/^들어갈 팀/)).toBeNull();
    fireEvent.click(screen.getByRole('checkbox', { name: /신입가/ }));
    fireEvent.click(screen.getByRole('button', { name: '선택한 1명 승인' }));
    expect(await screen.findByText('1명을 처리했습니다.')).toBeTruthy();
    expect(api.calls.find((c) => c.key === 'POST /v1/org/join-requests/approve')!.body).toEqual({
      items: [{ userId: U(7), role: 'planner', teamId: TEAM }],
    });
  });

  it('조직도 목록 보기: 대표자가 구성원의 팀·상위자를 바꾼다(본인 아래 사람은 상위자 후보에 없음)', async () => {
    as('owner');
    const api = fakeApi({
      'GET /v1/org/chart': () => [200, CHART],
      [`PUT /v1/org/members/${LEAD}/placement`]: () => [204, null],
    });
    renderApp('/organization?tab=chart');
    fireEvent.change(await screen.findByLabelText(/^보기/), { target: { value: 'list' } });
    fireEvent.click(await screen.findByRole('button', { name: '이팀장 배치 바꾸기' }));
    const parent = screen.getByLabelText(/^상위자/) as HTMLSelectElement;
    expect([...parent.options].map((o) => o.textContent)).toEqual(['상위자 없음', '김소유 (대표자)']);
    fireEvent.change(parent, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ teamId: TEAM, parentUserId: null }),
    );
  });

  it('팀장 후보: 설계사·보조자와 이 팀의 지금 팀장만(다른 팀 팀장은 빠진다)', async () => {
    as('owner');
    const TEAM2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    fakeApi({
      'GET /v1/org/chart': () => [
        200,
        {
          teams: [...CHART.teams, { id: TEAM2, name: '2팀', description: null, leaderUserId: U(7) }],
          members: [
            ...CHART.members,
            { userId: U(6), name: '최보조', role: 'assistant', teamId: null, parentUserId: ME_ID },
            { userId: U(7), name: '정팀장', role: 'team_lead', teamId: TEAM2, parentUserId: ME_ID },
          ],
        },
      ],
    });
    renderApp('/organization?tab=teams');
    const sel = (await screen.findByLabelText(/^1팀 팀장/)) as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['팀장 없음', '이팀장 (팀장)', '박설계 (설계사)', '최보조 (보조자)']);
    expect(sel.value).toBe(LEAD);
  });

  it('복사가 안 되면 복사할 내용을 화면에 보여 준다', async () => {
    as('owner');
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) } });
    fakeApi({
      'GET /v1/org': () => [200, { tenantId: T1, kind: 'org', name: '지점', phone: null, intro: null, joinCode: 'ABCD2345', officers: [] }],
      'GET /v1/org/chart': () => [200, CHART],
    });
    renderApp('/organization?tab=profile');
    fireEvent.click(await screen.findByRole('button', { name: '코드 복사' }));
    expect((await screen.findByRole('status')).textContent).toContain('ABCD-2345');
  });

  it('조직 정보: 코드·팀 가입 링크 복사, 코드 다시 발급은 확인 뒤에', async () => {
    as('owner');
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    let code = 'ABCD2345';
    const api = fakeApi({
      'GET /v1/org': () => [
        200,
        { tenantId: T1, kind: 'org', name: '지점', phone: null, intro: null, joinCode: code, officers: [{ userId: ME_ID, name: '김소유', office: 'owner' }] },
      ],
      'GET /v1/org/chart': () => [200, CHART],
      'POST /v1/org/join-code/rotate': () => ((code = 'WXYZ6789'), [200, { joinCode: code }]),
    });
    renderApp('/organization?tab=profile');
    expect((await screen.findByLabelText('조직 코드')).textContent).toBe('ABCD-2345');
    fireEvent.change(await screen.findByLabelText(/^링크에 담을 팀/), { target: { value: TEAM } });
    fireEvent.click(screen.getByRole('button', { name: '가입 링크 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/join\?code=ABCD-2345&team=/)));
    expect(await screen.findByText('가입 링크를 복사했습니다.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '코드 다시 발급' }));
    expect(api.calls.some((c) => c.key === 'POST /v1/org/join-code/rotate')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '다시 발급' }));
    await waitFor(() => expect(screen.getByLabelText('조직 코드').textContent).toBe('WXYZ-6789'));
  });
});
