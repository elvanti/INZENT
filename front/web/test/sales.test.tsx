// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { CustomerConsultations } from '../src/features/sales';
import { baseApi } from '../src/platform/api/baseApi';
import { store } from '../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// 내 페이지(/my)의 상담 기록·일정·실적(0075·0078) 탭과 요약. 계산은 shared 엔진, 서버는 보이는 행만 준다
const USER = '33333333-3333-4333-8333-333333333333';
const P2 = '44444444-4444-4444-8444-444444444444';
const C1 = '55555555-5555-4555-8555-555555555555';
const planner = () => signedIn(ME(T1, [{ tenantId: T1, tenantName: '김설계 사무소', kind: 'personal', role: 'planner' }]));
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  // 2026-12-14 10:00 KST(날짜만 고정, 타이머는 그대로)
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// 내 페이지 요약이 늘 부르는 재료(12월 달력 + 챙길 일 기간)
const SOURCES = 'GET /v1/schedule/sources?from=2026-11-14&to=2027-01-13';
const CONSULTS = 'GET /v1/consultations?from=2026-12-01&to=2026-12-31';
const PERF_URL = 'GET /v1/performance?month=2026-12';
const PERF = { members: [], teams: [], assignedPlannerIds: [], contracts: [] as object[], targets: [] as object[], team: null };
const summaryApi = {
  [SOURCES]: () => [200, { customers: [], policies: [], consultations: [] }] as [number, unknown],
  [PERF_URL]: () => [200, PERF] as [number, unknown],
};

const consult = (over = {}) => ({
  id: '66666666-6666-4666-8666-666666666666',
  tenantId: T1,
  plannerUserId: USER,
  customerId: null,
  customerName: '박가망',
  phone: '01011112222',
  stage: 'first_meeting',
  status: 'scheduled',
  at: '2026-12-10T14:30',
  memo: '첫 만남',
  placeAddress: null,
  placeDetail: null,
  remindMinutes: null,
  version: 1,
  ...over,
});

describe('상담 기록', () => {
  it('이달 목록·단계 집계를 보이고, 지난 예정은 "지난 예정", [완료]는 버전과 함께 보낸다', async () => {
    planner();
    const api = fakeApi({
      ...summaryApi,
      [CONSULTS]: () => [200, { items: [consult()] }],
      'PUT /v1/consultations/66666666-6666-4666-8666-666666666666/status': (b) => [200, consult({ ...(b as object), version: 2 })],
    });
    renderApp('/my?tab=consultations');
    const table = await screen.findByRole('table', { name: '상담 목록' });
    expect(within(table).getByText('박가망')).toBeTruthy();
    expect(within(table).getByText('지난 예정')).toBeTruthy();
    expect(within(table).getByText('12.10 오후 2:30')).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: '완료' }));
    await waitFor(() =>
      expect(api.calls.find((c) => c.key.startsWith('PUT'))?.body).toEqual({ status: 'done', version: 1 }),
    );
  });

  it('등록: 칸 검증 뒤 상담일·오전/오후·시·분을 한 시각으로 보내고, 미리 알림은 기본 30분 전', async () => {
    planner();
    const api = fakeApi({
      ...summaryApi,
      [CONSULTS]: () => [200, { items: [] }],
      'POST /v1/consultations': (b) => [201, consult(b as object)],
    });
    renderApp('/my?tab=consultations');
    fireEvent.click(await screen.findByRole('button', { name: '상담 등록' }));
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect(await screen.findByText('고객 이름을 입력하세요.')).toBeTruthy();
    expect(screen.getByText('상담 단계를 고르세요.')).toBeTruthy();
    type(/^고객 이름/, '이가망');
    type('연락처', '010-2222-3333');
    fireEvent.change(screen.getByRole('combobox', { name: /^상담 단계/ }), { target: { value: 'proposal' } });
    type(/^상담일/, '2026-12-20');
    fireEvent.change(screen.getByRole('combobox', { name: '오전/오후' }), { target: { value: 'am' } });
    fireEvent.change(screen.getByRole('combobox', { name: '시' }), { target: { value: '9' } });
    fireEvent.change(screen.getByRole('combobox', { name: '분' }), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/consultations')).toBe(true));
    expect(api.calls.find((c) => c.key === 'POST /v1/consultations')!.body).toEqual({
      customerId: null,
      customerName: '이가망',
      phone: '01022223333',
      stage: 'proposal',
      at: '2026-12-20T09:30',
      memo: '',
      placeAddress: null,
      placeDetail: null,
      remindMinutes: 30,
    });
  });

  it('미리 알림: 고른 시점을 보내고, "알리지 않음"이면 null, 고칠 때는 저장된 값을 보인다', async () => {
    planner();
    const row = consult({ remindMinutes: 1440 });
    const api = fakeApi({
      ...summaryApi,
      [CONSULTS]: () => [200, { items: [row] }],
      'POST /v1/consultations': (b) => [201, consult(b as object)],
      [`PATCH /v1/consultations/${row.id}`]: () => [200, row],
    });
    renderApp('/my?tab=consultations');
    fireEvent.click(await screen.findByRole('button', { name: '상담 등록' }));
    type(/^고객 이름/, '이가망');
    fireEvent.change(screen.getByRole('combobox', { name: /^상담 단계/ }), { target: { value: 'proposal' } });
    fireEvent.change(screen.getByRole('combobox', { name: /^미리 알림/ }), { target: { value: 'none' } });
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    await waitFor(() => expect(api.calls.find((c) => c.key === 'POST /v1/consultations')?.body).toMatchObject({ remindMinutes: null }));
    const table = await screen.findByRole('table', { name: '상담 목록' });
    fireEvent.click(within(table).getByRole('button', { name: '수정' }));
    expect((screen.getByRole('combobox', { name: /^미리 알림/ }) as HTMLSelectElement).value).toBe('1440');
    fireEvent.change(screen.getByRole('combobox', { name: /^미리 알림/ }), { target: { value: '60' } });
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.find((c) => c.key.startsWith('PATCH'))?.body).toMatchObject({ remindMinutes: 60, version: 1 }));
  });

  it('개인 가입 설계사(대표자 역할)도 본인 상담을 등록할 수 있다', async () => {
    signedIn(ME(T1)); // 기본 ME 는 개인 조직 대표자
    fakeApi({ ...summaryApi, [CONSULTS]: () => [200, { items: [] }] });
    renderApp('/my?tab=consultations');
    const btn = (await screen.findByRole('button', { name: '상담 등록' })) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    fireEvent.click(btn);
    expect(screen.getByLabelText(/^고객 이름/)).toBeTruthy();
  });
});

describe('일정', () => {
  it('챙길 일: 완료 표시 없는 지난 상담이 맨 위, 다가오는 생일·보험 만기, 달력에 표시', async () => {
    planner();
    fakeApi({
      ...summaryApi,
      [SOURCES]: () => [
        200,
        {
          customers: [{ id: C1, tenantId: T1, ownerUserId: USER, name: '김고객', phone: null, birthDate: '1980-12-18' }],
          policies: [{ policyId: '77777777-7777-4777-8777-777777777777', customerId: C1, productName: '든든종신', endDate: '2026-12-30' }],
          consultations: [consult()],
        },
      ],
    });
    renderApp('/my?tab=schedule');
    const list = await screen.findByRole('list', { name: '챙길 일' });
    const items = within(list).getAllByRole('listitem');
    expect(items[0]!.textContent).toContain('박가망');
    expect(items[0]!.textContent).toContain('완료 표시 누락');
    expect(list.textContent).toContain('생일');
    expect(list.textContent).toContain('D-4');
    expect(list.textContent).toContain('든든종신');
    fireEvent.click(screen.getByRole('button', { name: /^2026-12-18 일정 1건/ }));
    expect(within(await screen.findByRole('list', { name: '고른 날 일정' })).getByRole('link', { name: '김고객' })).toBeTruthy();
  });
});

describe('실적(신규 계약 증권, 0078)', () => {
  const contract = (over = {}) => ({
    id: '88888888-8888-4888-8888-888888888888',
    tenantId: T1,
    plannerUserId: USER,
    customerId: C1,
    status: 'in_force',
    monthlyPremium: 50000,
    contractDate: '2026-12-03',
    insurerName: '가나생명',
    productName: '건강보험',
    ...over,
  });

  it('대표는 조직 합계·설계사별 표를 보고, 실효·해지도 계약한 달에 세며, 내 신규 계약은 고객 증권으로 잇는다', async () => {
    signedIn();
    const lapsed = contract({ id: '99999999-9999-4999-8999-999999999999', plannerUserId: P2, status: 'lapsed', contractDate: '2026-12-10', monthlyPremium: 70000 });
    const prev = contract({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', plannerUserId: P2, contractDate: '2026-11-20', monthlyPremium: 150000 });
    const api = fakeApi({
      ...summaryApi,
      [PERF_URL]: () => [
        200,
        {
          members: [
            { userId: USER, tenantId: T1, name: '김대표', role: 'owner', teamId: null, active: true },
            { userId: P2, tenantId: T1, name: '이설계', role: 'planner', teamId: null, active: true },
          ],
          teams: [],
          assignedPlannerIds: [],
          contracts: [contract(), lapsed, prev],
          targets: [{ userId: USER, month: '2026-12', premium: 100000 }],
        },
      ],
    });
    renderApp('/my?tab=performance');
    const stats = await screen.findByLabelText('이달 실적');
    expect(stats.textContent).toBe('신규 계약2건월납보험료120,000원전월 대비-30,000원그중 실효·해지1건');
    // 메뉴 이름(실적, 유지율)은 빼고 본문만 본다
    expect(within(screen.getByRole('main')).queryByText(/유지율/)).toBeNull();
    expect(screen.queryByRole('button', { name: '실적 계약 등록' })).toBeNull();
    const rows = screen.getByRole('table', { name: '설계사별 실적' });
    const lee = within(rows).getByText('이설계').closest('tr')!;
    expect([...lee.querySelectorAll('td')].map((td) => td.textContent)).toEqual(['이설계', '1건', '70,000원', '-80,000원', '-', '1건']);
    expect(within(rows).getByText('50% (100,000원)')).toBeTruthy();
    expect(screen.getByText('내 월 목표 100,000원 · 달성률 50%')).toBeTruthy();
    const mine = screen.getByRole('table', { name: '이달 신규 계약' });
    expect(within(mine).getAllByRole('row')).toHaveLength(2);
    expect(within(mine).getByRole('link', { name: '가나생명 건강보험' }).getAttribute('href')).toBe(`/customers/${C1}?tab=policies`);
    expect(within(mine).getByText('유지')).toBeTruthy();
    // 실적 재료는 /performance 하나뿐이다(따로 넣던 실적 계약 목록이 없다)
    expect(api.calls.filter((c) => c.key.startsWith('GET /v1/sales-contracts'))).toEqual([]);
  });

  it('신규 계약이 없으면 고객 [가입내역]에서 넣으라고 알린다', async () => {
    planner();
    fakeApi(summaryApi);
    renderApp('/my?tab=performance');
    expect(await screen.findByText('2026년 12월 신규 계약이 없습니다.')).toBeTruthy();
    expect(screen.getByText(/고객 상세 \[가입내역\]에서 증권을/)).toBeTruthy();
  });

  // 팀 실적(0078 app.team_performance): 서버가 숫자만 준다
  const TEAM = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  const P3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const teamPerf = (lead: boolean, rows: object[]) => ({
    ...PERF,
    members: [
      { userId: USER, tenantId: T1, name: '김설계', role: lead ? 'team_lead' : 'planner', teamId: TEAM, active: true },
      { userId: P2, tenantId: T1, name: '이팀원', role: 'planner', teamId: TEAM, active: true },
      { userId: P3, tenantId: T1, name: '박다른', role: 'planner', teamId: null, active: true },
    ],
    teams: [{ id: TEAM, tenantId: T1, name: '1팀', leaderUserId: lead ? USER : P2 }],
    team: { id: TEAM, name: '1팀', lead, rows },
  });

  const cards = (group: string) =>
    within(screen.getByRole('group', { name: group }))
      .getAllByRole('listitem')
      .map((li) => li.textContent);

  it('팀장은 팀 합계와 조직도 카드(팀장 → 팀원, 실적 없는 팀원도 0건)를 본다', async () => {
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '예시 사무소', kind: 'organization', role: 'team_lead' }]));
    fakeApi({
      ...summaryApi,
      [PERF_URL]: () => [
        200,
        teamPerf(true, [
          { userId: USER, month: '2026-12', count: 2, premium: 120000, lostCount: 1 },
          { userId: USER, month: '2026-11', count: 1, premium: 50000, lostCount: 0 },
          { userId: P2, month: '2026-11', count: 1, premium: 30000, lostCount: 0 },
        ]),
      ],
    });
    renderApp('/my?tab=performance');
    const stats = await screen.findByLabelText('이달 팀 실적');
    expect(stats.textContent).toBe('팀 신규 계약2건팀 월납보험료120,000원전월 대비+40,000원그중 실효·해지1건');
    expect(screen.getByRole('heading', { name: '우리 팀 · 1팀' })).toBeTruthy();
    expect(cards('팀원별 실적')).toEqual([
      '김김설계팀장ME신규 2건120,000원전월 대비 +70,000원실효·해지 1건',
      '이이팀원설계사신규 0건0원전월 대비 -30,000원',
    ]);
    expect(within(screen.getByRole('region', { name: '팀장' })).getByRole('listitem', { name: '김설계(나)' })).toBeTruthy();
    // 다른 팀(박다른)은 나오지 않고, 엔진의 팀 범위 표(팀원 계약 없이 0으로 나오던 것)도 두지 않는다
    expect(screen.queryByText('박다른')).toBeNull();
    expect(screen.queryByRole('table', { name: '설계사별 실적' })).toBeNull();
  });

  it('팀원은 팀 합계와 팀 구성(이름)만 보고 다른 사람 숫자는 없다', async () => {
    planner();
    fakeApi({
      ...summaryApi,
      [PERF_URL]: () => [200, teamPerf(false, [{ userId: null, month: '2026-12', count: 3, premium: 90000, lostCount: 0 }])],
    });
    renderApp('/my?tab=performance');
    expect((await screen.findByLabelText('이달 팀 실적')).textContent).toBe(
      '팀 신규 계약3건팀 월납보험료90,000원전월 대비+90,000원그중 실효·해지0건',
    );
    expect(screen.queryByRole('group', { name: '팀원별 실적' })).toBeNull();
    expect(cards('팀 구성')).toEqual(['이이팀원팀장', '김김설계설계사ME']);
  });
});

describe('내 페이지', () => {
  const contract = (id: string, plannerUserId: string, monthlyPremium: number) => ({
    id,
    tenantId: T1,
    plannerUserId,
    customerId: C1,
    status: 'in_force',
    monthlyPremium,
    contractDate: '2026-12-03',
    insurerName: null,
    productName: '건강보험',
  });
  const C2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  // 내 것(USER)과 다른 설계사(P2) 것이 섞인 조직 재료
  const mixed = {
    ...summaryApi,
    [CONSULTS]: () => [200, { items: [] }] as [number, unknown],
    [SOURCES]: () =>
      [
        200,
        {
          customers: [
            { id: C1, tenantId: T1, ownerUserId: USER, name: '내고객', phone: null, birthDate: '1980-12-18' },
            { id: C2, tenantId: T1, ownerUserId: P2, name: '남고객', phone: null, birthDate: '1980-12-19' },
          ],
          policies: [
            { policyId: '77777777-7777-4777-8777-777777777777', customerId: C2, productName: '남의종신', endDate: '2026-12-30' },
          ],
          consultations: [
            consult(),
            consult({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', plannerUserId: P2, customerName: '남가망' }),
          ],
        },
      ] as [number, unknown],
    [PERF_URL]: () =>
      [
        200,
        {
          ...PERF,
          contracts: [
            contract('88888888-8888-4888-8888-888888888888', USER, 50000),
            contract('99999999-9999-4999-8999-999999999999', P2, 70000),
          ],
        },
      ] as [number, unknown],
  };

  it('왼쪽 메뉴의 상담 기록·일정·실적·유지율로 내 페이지 탭을 열고, 지금 탭의 메뉴가 켜진다', async () => {
    planner();
    fakeApi(mixed);
    renderApp('/my');
    expect(await screen.findByRole('heading', { level: 1, name: '내 페이지' })).toBeTruthy();
    const nav = within(screen.getByRole('navigation', { name: '주 메뉴' }));
    expect(screen.queryByRole('link', { name: '내 페이지' })).toBeNull();
    expect(screen.getByRole('tab', { name: '상담 기록' }).getAttribute('aria-selected')).toBe('true');
    expect(nav.getByRole('link', { name: '상담 기록' }).getAttribute('aria-current')).toBe('page');
    // 왼쪽 메뉴에서 일정으로 이동
    fireEvent.click(nav.getByRole('link', { name: '일정' }));
    expect(await screen.findByRole('table', { name: '2026년 12월 달력' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '일정' }).getAttribute('aria-selected')).toBe('true');
    expect(nav.getByRole('link', { name: '일정' }).getAttribute('aria-current')).toBe('page');
    expect(nav.getByRole('link', { name: '상담 기록' }).getAttribute('aria-current')).toBeNull();
    // 일정 탭에 전체 목록이 있으므로 머리의 짧은 목록은 빠진다
    expect(screen.getAllByRole('list', { name: '챙길 일' })).toHaveLength(1);
    // 실적·유지율로 이동
    fireEvent.click(nav.getByRole('link', { name: '실적·유지율' }));
    expect(screen.getByRole('tab', { name: '실적' }).getAttribute('aria-selected')).toBe('true');
  });

  it.each([
    ['/consultations', '상담 기록'],
    ['/schedule', '일정'],
    ['/performance', '실적'],
  ])('옛 주소 %s 는 내 페이지의 %s 탭으로 간다', async (path, name) => {
    planner();
    fakeApi(mixed);
    renderApp(path);
    expect((await screen.findByRole('tab', { name })).getAttribute('aria-selected')).toBe('true');
  });

  it('대표의 요약은 조직 전체가 아니라 본인 기록만 센다', async () => {
    signedIn();
    fakeApi(mixed);
    renderApp('/my');
    const list = await screen.findByRole('list', { name: '챙길 일' });
    expect(list.textContent).toContain('박가망');
    expect(list.textContent).toContain('내고객');
    expect(list.textContent).not.toMatch(/남가망|남고객|남의종신/);
    const summary = screen.getByRole('region', { name: '내 이달 요약' });
    await waitFor(() => expect(summary.textContent).toContain('신규 월납보험료50,000원'));
    expect(summary.textContent).toContain('예정 상담1건');
  });

  it('보조의 요약은 배정 설계사 기록을 합친다', async () => {
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '가나 지점', kind: 'org', role: 'assistant' }]));
    fakeApi(mixed);
    renderApp('/my');
    const summary = await screen.findByRole('region', { name: '담당 설계사 이달 요약' });
    await waitFor(() => expect(summary.textContent).toContain('신규 월납보험료120,000원'));
    await waitFor(() => expect(summary.textContent).toContain('예정 상담2건'));
  });

  it('상담을 완료로 바꾸면 요약도 다시 센다', async () => {
    planner();
    let status = 'scheduled';
    fakeApi({
      ...summaryApi,
      [CONSULTS]: () => [200, { items: [consult({ status })] }],
      [SOURCES]: () => [200, { customers: [], policies: [], consultations: [consult({ status })] }],
      'PUT /v1/consultations/66666666-6666-4666-8666-666666666666/status': () => {
        status = 'done';
        return [200, consult({ status, version: 2 })];
      },
    });
    renderApp('/my');
    const summary = await screen.findByRole('region', { name: '내 이달 요약' });
    await waitFor(() => expect(summary.textContent).toContain('예정 상담1건완료 상담0건'));
    fireEvent.click(await screen.findByRole('button', { name: '완료' }));
    await waitFor(() => expect(summary.textContent).toContain('예정 상담0건완료 상담1건'));
  });
});

describe('고객과 상담 연결', () => {
  const found = `GET /v1/customers?q=${encodeURIComponent('홍예')}&ownerUserId=${USER}&sort=name&limit=5&offset=0`;
  const base = {
    ...summaryApi,
    [CONSULTS]: () => [200, { items: [] }] as [number, unknown],
    [found]: () => [200, { items: [{ id: C1, name: '홍예시', phone: '01033334444', birthDate: '1980-12-18' }], total: 1 }] as [number, unknown],
    'POST /v1/consultations': (b: unknown) => [201, consult(b as object)] as [number, unknown],
  };
  const open = async () => {
    renderApp('/my');
    fireEvent.click(await screen.findByRole('button', { name: '상담 등록' }));
    for (const name of ['홍', '홍예']) type(/^고객 이름/, name);
    fireEvent.click(await screen.findByRole('button', { name: '홍예시 · 1980-12-18 · 01033334444 연결' }));
    fireEvent.change(screen.getByRole('combobox', { name: /^상담 단계/ }), { target: { value: 'proposal' } });
  };
  const sent = async (api: ReturnType<typeof fakeApi>) => {
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/consultations')).toBe(true));
    return api.calls.find((c) => c.key === 'POST /v1/consultations')!.body;
  };

  it('내 고객을 골라 이으면 이름·연락처가 채워지고 고객 id 를 보낸다. 글자마다 찾지 않는다', async () => {
    planner();
    const api = fakeApi(base);
    await open();
    expect((screen.getByLabelText(/^고객 이름/) as HTMLInputElement).readOnly).toBe(true);
    expect(await sent(api)).toMatchObject({ customerId: C1, customerName: '홍예시', phone: '01033334444' });
    expect(api.calls.filter((c) => c.key.startsWith('GET /v1/customers'))).toHaveLength(1);
  });

  it('연결을 해제하면 고객 id 없이 보낸다', async () => {
    planner();
    const api = fakeApi(base);
    await open();
    fireEvent.click(screen.getByRole('button', { name: '연결 해제' }));
    expect(await sent(api)).toMatchObject({ customerId: null, customerName: '홍예시' });
  });

  it('이은 상담을 고쳐도 연결이 남는다', async () => {
    planner();
    const row = consult({ customerId: C1, customerName: '홍예시' });
    const api = fakeApi({
      ...summaryApi,
      [CONSULTS]: () => [200, { items: [row] }],
      [`PATCH /v1/consultations/${row.id}`]: () => [200, row],
    });
    renderApp('/my');
    const table = await screen.findByRole('table', { name: '상담 목록' });
    expect(within(table).getByRole('link', { name: '홍예시' }).getAttribute('href')).toBe(`/customers/${C1}?tab=consultations`);
    fireEvent.click(within(table).getByRole('button', { name: '수정' }));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.calls.find((c) => c.key.startsWith('PATCH'))?.body).toMatchObject({ customerId: C1, version: 1 }));
  });
});

describe('고객 상세 [상담 이력]', () => {
  const history = (items: object[]) => {
    planner();
    fakeApi({ [`GET /v1/consultations?customerId=${C1}`]: () => [200, { items }] });
    store.dispatch(baseApi.util.resetApiState());
    render(
      <Provider store={store}>
        <MemoryRouter>
          <CustomerConsultations customerId={C1} />
        </MemoryRouter>
      </Provider>,
    );
  };
  it('그 고객의 상담만 불러 날짜·단계·상태·내용을 보인다', async () => {
    history([consult({ customerId: C1, status: 'done' })]);
    const list = await screen.findByRole('list', { name: '상담 이력' });
    expect(list.textContent).toContain('2026.12.10 오후 2:30 · 초회상담완료첫 만남');
  });
  it('이은 상담이 없으면 연결 방법을 알린다', async () => {
    history([]);
    expect(await screen.findByText(/이 고객과 이은 상담이 없습니다/)).toBeTruthy();
  });
});

describe('월 목표', () => {
  it('목표를 정하면 달성률이 요약과 탭에 나오고, 비워서 저장하면 지운다', async () => {
    planner();
    let premium: number | null = null;
    const api = fakeApi({
      ...summaryApi,
      [PERF_URL]: () => [
        200,
        {
          ...PERF,
          contracts: [
            {
              id: '88888888-8888-4888-8888-888888888888', tenantId: T1, plannerUserId: USER, customerId: C1, status: 'in_force', monthlyPremium: 50000,
              contractDate: '2026-12-03', insurerName: null, productName: '건강보험',
            },
          ],
          targets: premium === null ? [] : [{ userId: USER, month: '2026-12', premium }],
        },
      ],
      'PUT /v1/performance/targets/2026-12': (b) => {
        premium = (b as { premium: number | null }).premium;
        return [204, null];
      },
    });
    renderApp('/my?tab=performance');
    const summary = await screen.findByRole('region', { name: '내 이달 요약' });
    await waitFor(() => expect(summary.textContent).toContain('목표 달성률목표 없음'));
    fireEvent.click(await screen.findByRole('button', { name: '목표 정하기' }));
    type(/^내 월 목표/, '0');
    fireEvent.click(screen.getByRole('button', { name: '목표 저장' }));
    expect((await screen.findByRole('alert')).textContent).toContain('1원 이상');
    type(/^내 월 목표/, '200,000');
    fireEvent.click(screen.getByRole('button', { name: '목표 저장' }));
    expect(await screen.findByText('내 월 목표 200,000원 · 달성률 25%')).toBeTruthy();
    expect(summary.textContent).toContain('목표 달성률25%');
    fireEvent.click(screen.getByRole('button', { name: '목표 바꾸기' }));
    type(/^내 월 목표/, '');
    fireEvent.click(screen.getByRole('button', { name: '목표 저장' }));
    expect(await screen.findByText('내 월 목표가 없습니다.')).toBeTruthy();
    expect(api.calls.filter((c) => c.key.startsWith('PUT')).map((c) => c.body)).toEqual([{ premium: 200000 }, { premium: null }]);
  });
});
