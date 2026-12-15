// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import { CustomerConsultations } from '../src/features/sales';
import { baseApi } from '../src/platform/api/baseApi';
import { store } from '../src/state/store';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// 내 페이지(/my)의 상담 기록·일정·실적·유지율(0075) 탭과 요약. 계산은 shared 엔진, 서버는 보이는 행만 준다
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
const PERF = { members: [], teams: [], assignedPlannerIds: [], contracts: [] as object[], targets: [] as object[] };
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

  it('등록: 칸 검증 뒤 상담일·오전/오후·시·분을 한 시각으로 보낸다', async () => {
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
    });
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

describe('실적·유지율', () => {
  const contract = (over = {}) => ({
    id: '88888888-8888-4888-8888-888888888888',
    tenantId: T1,
    plannerUserId: USER,
    status: 'in_force',
    monthlyPremium: 50000,
    expectedDate: null,
    contractDate: '2026-12-03',
    firstPaidDate: null,
    paidInstallments: 1,
    insurerName: null,
    productName: '건강보험',
    version: 1,
    ...over,
  });

  it('대표는 조직 합계·설계사별 표를 보고, 13회차 유지율을 보험료 기준으로 계산한다', async () => {
    signedIn();
    const lapsed = contract({ id: '99999999-9999-4999-8999-999999999999', plannerUserId: P2, status: 'lapsed', contractDate: '2025-06-10', paidInstallments: 5 });
    const kept = contract({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', plannerUserId: P2, contractDate: '2025-06-20', paidInstallments: 18, monthlyPremium: 150000 });
    fakeApi({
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
          contracts: [contract(), lapsed, kept],
          targets: [{ userId: USER, month: '2026-12', premium: 100000 }],
        },
      ],
      [`GET /v1/sales-contracts?plannerUserId=${USER}`]: () => [200, { items: [] }],
    });
    renderApp('/my?tab=performance');
    const stats = await screen.findByLabelText('이달 실적');
    expect(stats.textContent).toContain('성립1건');
    expect(stats.textContent).toContain('50,000원');
    // 13회차 납입 달(2026-06) 지난 계약 2건 중 보험료 150,000 / 200,000 = 75%
    expect(stats.textContent).toContain('13회차 유지율75%');
    const rows = screen.getByRole('table', { name: '설계사별 실적' });
    expect(within(rows).getByText('이설계')).toBeTruthy();
    expect(within(rows).getByText('낮음')).toBeTruthy();
    expect(within(rows).getByText('50% (100,000원)')).toBeTruthy();
    expect(screen.getByText('내 월 목표 100,000원 · 달성률 50%')).toBeTruthy();
  });

  it('실적 계약 등록: 성립이면 계약일이 있어야 하고, 예정으로 바꾸면 예정일을 보낸다', async () => {
    planner();
    const api = fakeApi({
      ...summaryApi,
      [`GET /v1/sales-contracts?plannerUserId=${USER}`]: () => [200, { items: [] }],
      'POST /v1/sales-contracts': (b) => [201, { ...contract(b as object), customerId: null, customerName: null }],
    });
    renderApp('/my?tab=performance');
    fireEvent.click(await screen.findByRole('button', { name: '실적 계약 등록' }));
    type(/^월납보험료/, '70,000');
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect((await screen.findByRole('alert')).textContent).toContain('계약일');
    fireEvent.change(screen.getByRole('combobox', { name: /^상태/ }), { target: { value: 'planned' } });
    type(/^예정일/, '2026-12-28');
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    await waitFor(() => expect(api.calls.some((c) => c.key === 'POST /v1/sales-contracts')).toBe(true));
    expect(api.calls.find((c) => c.key === 'POST /v1/sales-contracts')!.body).toMatchObject({
      status: 'planned',
      monthlyPremium: 70000,
      expectedDate: '2026-12-28',
      contractDate: null,
      paidInstallments: 0,
    });
  });

  it('실적 계약 등록: 상태를 빈 값으로 두면 보내지 않고 상태를 고르라고 한다', async () => {
    planner();
    const api = fakeApi({
      ...summaryApi,
      [`GET /v1/sales-contracts?plannerUserId=${USER}`]: () => [200, { items: [] }],
    });
    renderApp('/my?tab=performance');
    fireEvent.click(await screen.findByRole('button', { name: '실적 계약 등록' }));
    fireEvent.change(screen.getByRole('combobox', { name: /^상태/ }), { target: { value: '' } });
    type(/^월납보험료/, '70,000');
    type(/^예정일/, '2026-12-28');
    fireEvent.click(screen.getByRole('button', { name: '등록' }));
    expect((await screen.findByRole('alert')).textContent).toContain('계약 상태를 골라 주세요.');
    expect(api.calls.some((c) => c.key === 'POST /v1/sales-contracts')).toBe(false);
  });
});

describe('내 페이지', () => {
  const contract = (id: string, plannerUserId: string, monthlyPremium: number) => ({
    id,
    tenantId: T1,
    plannerUserId,
    status: 'in_force',
    monthlyPremium,
    expectedDate: null,
    contractDate: '2026-12-03',
    firstPaidDate: null,
    paidInstallments: 1,
    insurerName: null,
    productName: null,
    version: 1,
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

  it('메뉴는 내 페이지 하나이고, 탭을 바꾸면 그 탭 내용이 열린다', async () => {
    planner();
    fakeApi(mixed);
    renderApp('/my');
    expect(await screen.findByRole('heading', { level: 1, name: '내 페이지' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '내 페이지' }).getAttribute('aria-current')).toBe('page');
    for (const name of ['상담 기록', '일정', '실적·유지율']) expect(screen.queryByRole('link', { name })).toBeNull();
    expect(screen.getByRole('tab', { name: '상담 기록' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.mouseDown(screen.getByRole('tab', { name: '일정' }), { button: 0 });
    expect(await screen.findByRole('table', { name: '2026년 12월 달력' })).toBeTruthy();
    // 일정 탭에 전체 목록이 있으므로 머리의 짧은 목록은 빠진다
    expect(screen.getAllByRole('list', { name: '챙길 일' })).toHaveLength(1);
  });

  it.each([
    ['/consultations', '상담 기록'],
    ['/schedule', '일정'],
    ['/performance', '실적·유지율'],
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
    await waitFor(() => expect(summary.textContent).toContain('성립 월납보험료50,000원'));
    expect(summary.textContent).toContain('예정 상담1건');
  });

  it('보조의 요약은 배정 설계사 기록을 합친다', async () => {
    signedIn(ME(T1, [{ tenantId: T1, tenantName: '가나 지점', kind: 'org', role: 'assistant' }]));
    fakeApi(mixed);
    renderApp('/my');
    const summary = await screen.findByRole('region', { name: '담당 설계사 이달 요약' });
    await waitFor(() => expect(summary.textContent).toContain('성립 월납보험료120,000원'));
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
              id: '88888888-8888-4888-8888-888888888888', tenantId: T1, plannerUserId: USER, status: 'in_force', monthlyPremium: 50000,
              expectedDate: null, contractDate: '2026-12-03', firstPaidDate: null, paidInstallments: 1, insurerName: null, productName: null, version: 1,
            },
          ],
          targets: premium === null ? [] : [{ userId: USER, month: '2026-12', premium }],
        },
      ],
      [`GET /v1/sales-contracts?plannerUserId=${USER}`]: () => [200, { items: [] }],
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
