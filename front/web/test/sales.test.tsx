// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';

// 0075 상담 기록·일정·실적·유지율 화면. 계산은 shared 엔진, 서버는 보이는 행만 준다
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
      'GET /v1/consultations?from=2026-12-01&to=2026-12-31': () => [200, { items: [consult()] }],
      'PUT /v1/consultations/66666666-6666-4666-8666-666666666666/status': (b) => [200, consult({ ...(b as object), version: 2 })],
    });
    renderApp('/consultations');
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
      'GET /v1/consultations?from=2026-12-01&to=2026-12-31': () => [200, { items: [] }],
      'POST /v1/consultations': (b) => [201, consult(b as object)],
    });
    renderApp('/consultations');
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
    fakeApi({ 'GET /v1/consultations?from=2026-12-01&to=2026-12-31': () => [200, { items: [] }] });
    renderApp('/consultations');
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
      'GET /v1/schedule/sources?from=2026-11-14&to=2027-01-13': () => [
        200,
        {
          customers: [{ id: C1, tenantId: T1, ownerUserId: USER, name: '김고객', phone: null, birthDate: '1980-12-18' }],
          policies: [{ policyId: '77777777-7777-4777-8777-777777777777', customerId: C1, productName: '든든종신', endDate: '2026-12-30' }],
          consultations: [consult()],
        },
      ],
    });
    renderApp('/schedule');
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
      'GET /v1/performance': () => [
        200,
        {
          members: [
            { userId: USER, tenantId: T1, name: '김대표', role: 'owner', teamId: null, active: true },
            { userId: P2, tenantId: T1, name: '이설계', role: 'planner', teamId: null, active: true },
          ],
          teams: [],
          assignedPlannerIds: [],
          contracts: [contract(), lapsed, kept],
        },
      ],
      'GET /v1/sales-contracts': () => [200, { items: [] }],
    });
    renderApp('/performance');
    const stats = await screen.findByLabelText('이달 실적');
    expect(stats.textContent).toContain('성립1건');
    expect(stats.textContent).toContain('50,000원');
    // 13회차 납입 달(2026-06) 지난 계약 2건 중 보험료 150,000 / 200,000 = 75%
    expect(stats.textContent).toContain('13회차 유지율75%');
    const rows = screen.getByRole('table', { name: '설계사별 실적' });
    expect(within(rows).getByText('이설계')).toBeTruthy();
    expect(within(rows).getByText('낮음')).toBeTruthy();
  });

  it('실적 계약 등록: 성립이면 계약일이 있어야 하고, 예정으로 바꾸면 예정일을 보낸다', async () => {
    planner();
    const api = fakeApi({
      'GET /v1/performance': () => [200, { members: [], teams: [], assignedPlannerIds: [], contracts: [] }],
      'GET /v1/sales-contracts': () => [200, { items: [] }],
      'POST /v1/sales-contracts': (b) => [201, { ...contract(b as object), customerId: null, customerName: null }],
    });
    renderApp('/performance');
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
});
