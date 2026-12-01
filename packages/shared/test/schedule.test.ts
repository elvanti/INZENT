import { describe, expect, it } from 'vitest';
import {
  SCHEDULE_KINDS,
  buildScheduleEvents,
  canViewScheduleOf,
  filterVisibleScheduleSources,
  groupScheduleByDate,
  scheduleAddDays,
  scheduleDaysBetween,
  scheduleFormatDday,
  scheduleIsValidDate,
  scheduleMonthCalendar,
  scheduleMonthGridRange,
  scheduleResolveMaturity,
  scheduleShiftMonth,
  scheduleUpcomingTouches,
  scheduleWeekday,
  scheduleYearlyDate,
  type ScheduleConsultation,
  type ScheduleCustomer,
  type ScheduleSources,
  type ScheduleViewer,
} from '../src/index.js';

const T1 = 'tenant-1';
const TODAY = '2026-11-17';

const customer = (p: Partial<ScheduleCustomer> & Pick<ScheduleCustomer, 'id'>): ScheduleCustomer => ({
  tenantId: T1,
  ownerUserId: 'p1',
  name: `고객${p.id}`,
  phone: null,
  birthDate: null,
  ...p,
});

const consult = (p: Partial<ScheduleConsultation> & Pick<ScheduleConsultation, 'id' | 'at'>): ScheduleConsultation => ({
  tenantId: T1,
  plannerUserId: 'p1',
  customerId: 'c1',
  customerName: '홍길동',
  phone: null,
  stageLabel: '초회상담',
  status: 'scheduled',
  ...p,
});

describe('날짜 계산', () => {
  it('엄격한 날짜 검사(윤년 포함)', () => {
    expect(scheduleIsValidDate('2028-02-29')).toBe(true);
    expect(scheduleIsValidDate('2027-02-29')).toBe(false);
    expect(scheduleIsValidDate('2026-11-31')).toBe(false);
    expect(scheduleIsValidDate('2026-1-05')).toBe(false);
    expect(scheduleIsValidDate('2026.11.05')).toBe(false);
  });

  it('일수 더하기·차이, 해와 윤달을 넘어도 맞다', () => {
    expect(scheduleAddDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(scheduleAddDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(scheduleAddDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(scheduleDaysBetween('2026-11-17', '2026-12-17')).toBe(30);
    expect(scheduleDaysBetween('2026-11-17', '2026-11-10')).toBe(-7);
  });

  it('요일은 월요일 0', () => {
    expect(scheduleWeekday('2026-11-16')).toBe(0); // 월
    expect(scheduleWeekday('2026-11-22')).toBe(6); // 일
  });

  it('반복 날짜: 2월 29일은 평년에 2월 28일, 없는 날짜는 null', () => {
    expect(scheduleYearlyDate(2027, 2, 29)).toBe('2027-02-28');
    expect(scheduleYearlyDate(2028, 2, 29)).toBe('2028-02-29');
    expect(scheduleYearlyDate(2026, 4, 31)).toBeNull();
    expect(scheduleYearlyDate(2026, 13, 1)).toBeNull();
    expect(scheduleYearlyDate(2026, 0, 1)).toBeNull();
  });

  it('만기 표기 풀기', () => {
    expect(scheduleResolveMaturity('2045-03-01', null)).toEqual({ date: '2045-03-01' });
    expect(scheduleResolveMaturity('2045.3.1', null)).toEqual({ date: '2045-03-01' });
    expect(scheduleResolveMaturity('2045년 3월 1일', null)).toEqual({ date: '2045-03-01' });
    expect(scheduleResolveMaturity('100세 만기', '1985-06-10')).toEqual({ date: '2085-06-10' });
    expect(scheduleResolveMaturity('90세만기', '1988-02-29')).toEqual({ date: '2078-02-28' });
    expect(scheduleResolveMaturity('100세 만기', null)).toEqual({ date: null, reason: 'no_birth_date' });
    expect(scheduleResolveMaturity('종신', '1985-06-10')).toEqual({ date: null, reason: 'unknown_format' });
    expect(scheduleResolveMaturity('2045-02-30', null)).toEqual({ date: null, reason: 'invalid_date' });
  });

  it('D-day 표기', () => {
    expect(scheduleFormatDday(0)).toBe('D-DAY');
    expect(scheduleFormatDday(7)).toBe('D-7');
    expect(scheduleFormatDday(-2)).toBe('D+2');
  });
});

describe('일정 펼치기', () => {
  it('생일은 기간이 걸친 해마다, 만 나이 제목', () => {
    const { events } = buildScheduleEvents(
      { customers: [customer({ id: 'c1', birthDate: '1985-01-05' })] },
      { from: '2026-12-01', to: '2028-01-31' },
    );
    expect(events.map((e) => [e.date, e.title])).toEqual([
      ['2027-01-05', '생일(만 42세)'],
      ['2028-01-05', '생일(만 43세)'],
    ]);
    expect(events[0]!.id).not.toBe(events[1]!.id);
  });

  it('2월 29일생은 평년 2월 28일에 생일', () => {
    const { events } = buildScheduleEvents(
      { customers: [customer({ id: 'c1', birthDate: '1996-02-29' })] },
      { from: '2027-02-01', to: '2028-03-31' },
    );
    expect(events.map((e) => e.date)).toEqual(['2027-02-28', '2028-02-29']);
  });

  it('기념일·자동차/화재 만기·면책 종료, 보험사·메모', () => {
    const c = customer({
      id: 'c1',
      anniversaries: [{ id: 'a1', name: '결혼기념일', month: 11, day: 20, memo: '꽃' }],
      carInsurance: { date: '2026-11-25', company: '삼성', memo: '갱신 비교' },
      fireInsurance: { date: '2027-03-01' },
      disclaimerEnd: { date: '2026-11-30', memo: '암 감액 종료' },
    });
    const { events, unresolved } = buildScheduleEvents({ customers: [c] }, { from: '2026-11-01', to: '2026-11-30' });
    expect(unresolved).toEqual([]);
    expect(events.map((e) => [e.date, e.kind, e.title, e.detail, e.memo])).toEqual([
      ['2026-11-20', 'anniversary', '결혼기념일', '', '꽃'],
      ['2026-11-25', 'car_insurance', '자동차보험 만기', '삼성', '갱신 비교'],
      ['2026-11-30', 'disclaimer_end', '면책·감액 종료', '', '암 감액 종료'],
    ]);
  });

  it('증권 만기: 유지 증권만, N세 만기 계산, 못 풀면 unresolved', () => {
    const sources: ScheduleSources = {
      customers: [customer({ id: 'c1', birthDate: '1957-12-03' }), customer({ id: 'c2' })],
      policies: [
        { policyId: 'p1', customerId: 'c1', productName: '든든종신', endDate: '70세 만기', status: '유지' },
        { policyId: 'p2', customerId: 'c1', productName: '해지한 암보험', endDate: '2026-12-10', status: '해지' },
        { policyId: 'p3', customerId: 'c1', productName: '실손', endDate: '2026-12-20' },
        { policyId: 'p4', customerId: 'c2', productName: '치아', endDate: '100세 만기' },
        { policyId: 'p5', customerId: 'zz', productName: '고아', endDate: '2026-12-01' },
      ],
    };
    const { events, unresolved } = buildScheduleEvents(
      sources,
      { from: '2026-12-01', to: '2027-12-31' },
      { kinds: ['policy_maturity'] },
    );
    expect(events.map((e) => [e.sourceId, e.date, e.title, e.detail])).toEqual([
      ['p3', '2026-12-20', '실손 만기', ''],
      ['p1', '2027-12-03', '든든종신 만기', '70세 만기'],
    ]);
    expect(unresolved.map((u) => [u.sourceId, u.reason])).toEqual([
      ['p4', 'no_birth_date'],
      ['p5', 'no_customer'],
    ]);
  });

  it('잘못된 날짜는 unresolved, 기간과 상관없이 모두 알린다', () => {
    const c = customer({
      id: 'c1',
      birthDate: '1990-02-30',
      anniversaries: [{ id: 'a1', name: '첫 만남', month: 4, day: 31 }],
      carInsurance: { date: '2027-13-01' },
    });
    const { events, unresolved } = buildScheduleEvents({ customers: [c] }, { from: '2026-11-01', to: '2026-11-30' });
    expect(events).toEqual([]);
    expect(unresolved.map((u) => [u.kind, u.reason])).toEqual([
      ['birthday', 'invalid_date'],
      ['anniversary', 'invalid_date'],
      ['car_insurance', 'invalid_date'],
    ]);
  });

  it('상담: 취소 제외, 시각 포함, 가망 고객(customerId null)도 넣는다', () => {
    const { events } = buildScheduleEvents(
      {
        customers: [],
        consultations: [
          consult({ id: 's1', at: '2026-11-18T13:00' }),
          consult({ id: 's2', at: '2026-11-18T10:30', status: 'done', customerId: null, customerName: '가망' }),
          consult({ id: 's3', at: '2026-11-19T10:00', status: 'canceled' }),
        ],
      },
      { from: '2026-11-01', to: '2026-11-30' },
    );
    expect(events.map((e) => [e.sourceId, e.time, e.consultStatus, e.customerId])).toEqual([
      ['s2', '10:30', 'done', null],
      ['s1', '13:00', 'scheduled', 'c1'],
    ]);
  });

  it('정렬: 날짜 → 종일 먼저 → 시각 → 종류 순서 → 이름', () => {
    const { events } = buildScheduleEvents(
      {
        customers: [
          customer({ id: 'c2', name: '나', birthDate: '1990-11-20' }),
          customer({ id: 'c1', name: '가', birthDate: '1991-11-20', carInsurance: { date: '2026-11-20' } }),
        ],
        consultations: [consult({ id: 's1', at: '2026-11-20T09:00' })],
      },
      { from: '2026-11-20', to: '2026-11-20' },
    );
    expect(events.map((e) => `${e.kind}:${e.customerName}`)).toEqual([
      'birthday:가',
      'birthday:나',
      'car_insurance:가',
      'consultation:홍길동',
    ]);
  });

  it('종류 필터, 잘못된 기간은 빈 목록', () => {
    const sources: ScheduleSources = {
      customers: [customer({ id: 'c1', birthDate: '1990-11-20', carInsurance: { date: '2026-11-21' } })],
    };
    const period = { from: '2026-11-01', to: '2026-11-30' };
    expect(buildScheduleEvents(sources, period, { kinds: ['car_insurance'] }).events.map((e) => e.kind)).toEqual(['car_insurance']);
    expect(buildScheduleEvents(sources, period, { kinds: [] }).events).toHaveLength(2);
    expect(buildScheduleEvents(sources, { from: '2026-12-01', to: '2026-11-01' }).events).toEqual([]);
    expect(buildScheduleEvents(sources, { from: '2026-11-31', to: '2026-12-01' }).events).toEqual([]);
  });

  it('날짜별 묶기', () => {
    const { events } = buildScheduleEvents(
      { customers: [customer({ id: 'c1', birthDate: '1990-11-20', carInsurance: { date: '2026-11-20' } })] },
      { from: '2026-11-01', to: '2026-11-30' },
    );
    expect([...groupScheduleByDate(events).entries()].map(([d, l]) => [d, l.length])).toEqual([['2026-11-20', 2]]);
  });
});

describe('월간 캘린더', () => {
  it('월요일 시작 6주 42칸, 앞뒤 달 칸, 오늘·개수', () => {
    const range = scheduleMonthGridRange(2026, 11);
    expect(range).toEqual({ from: '2026-10-26', to: '2026-12-06' });
    const { events } = buildScheduleEvents(
      { customers: [customer({ id: 'c1', birthDate: '1990-11-17', carInsurance: { date: '2026-11-17' } })] },
      range,
    );
    const cal = scheduleMonthCalendar(2026, 11, events, TODAY);
    expect(cal.weeks).toHaveLength(6);
    expect(cal.weeks.every((w) => w.length === 7)).toBe(true);
    const days = cal.weeks.flat();
    expect(days[0]).toMatchObject({ date: '2026-10-26', inMonth: false, weekday: 0 });
    expect(days[6]).toMatchObject({ date: '2026-11-01', inMonth: true, weekday: 6, day: 1 });
    expect(days.at(-1)).toMatchObject({ date: '2026-12-06', inMonth: false });
    const today = days.find((d) => d.isToday)!;
    expect(today.date).toBe(TODAY);
    expect(today.counts).toEqual({ birthday: 1, car_insurance: 1 });
    expect(days.filter((d) => d.inMonth)).toHaveLength(30);
  });

  it('1일이 월요일인 달도 6주(뒤 달로 채움)', () => {
    expect(scheduleMonthGridRange(2027, 2)).toEqual({ from: '2027-02-01', to: '2027-03-14' });
  });

  it('달 이동', () => {
    expect(scheduleShiftMonth(2026, 12, 1)).toEqual({ year: 2027, month: 1 });
    expect(scheduleShiftMonth(2026, 1, -1)).toEqual({ year: 2025, month: 12 });
    expect(scheduleShiftMonth(2026, 11, -23)).toEqual({ year: 2024, month: 12 });
  });
});

describe('고객터치 목록', () => {
  const sources: ScheduleSources = {
    customers: [
      customer({ id: 'c1', name: '생일7', birthDate: '1990-11-24' }), // D-7 포함
      customer({ id: 'c2', name: '생일8', birthDate: '1990-11-25' }), // D-8 제외
      customer({ id: 'c3', name: '차30', carInsurance: { date: '2026-12-17' } }), // D-30 포함
      customer({ id: 'c4', name: '차31', carInsurance: { date: '2026-12-18' } }), // D-31 제외
      customer({ id: 'c5', name: '지난생일', birthDate: '1990-11-16' }), // 지난 일정 제외
    ],
    consultations: [
      consult({ id: 's1', at: '2026-11-17T09:00', customerName: '오늘상담' }),
      consult({ id: 's2', at: '2026-11-10T10:00', customerName: '지난예정' }),
      consult({ id: 's3', at: '2026-11-12T10:00', customerName: '지난완료', status: 'done' }),
      consult({ id: 's4', at: '2026-11-21T10:00', customerName: '나흘뒤' }), // D-4 > 3 제외
      consult({ id: 's5', at: '2026-10-01T10:00', customerName: '너무오래' }), // 30일 넘게 지남
    ],
  };

  it('리드 기간 경계, 지난 예정 상담이 맨 위, 완료 상담 제외', () => {
    const touches = scheduleUpcomingTouches(sources, TODAY);
    expect(touches.map((t) => [t.event.customerName, t.ddayLabel, t.overdue])).toEqual([
      ['지난예정', 'D+7', true],
      ['오늘상담', 'D-DAY', false],
      ['생일7', 'D-7', false],
      ['차30', 'D-30', false],
    ]);
  });

  it('리드 기간·거슬러 보는 기간 바꾸기', () => {
    const touches = scheduleUpcomingTouches(sources, TODAY, {
      leadDays: { birthday: 8, consultation: 4 },
      overdueLookbackDays: 60,
      kinds: ['birthday', 'consultation'],
    });
    expect(touches.map((t) => t.event.customerName)).toEqual(['너무오래', '지난예정', '오늘상담', '나흘뒤', '생일7', '생일8']);
  });
});

describe('열람 범위', () => {
  const sources: ScheduleSources = {
    customers: [
      customer({ id: 'c1', ownerUserId: 'p1' }),
      customer({ id: 'c2', ownerUserId: 'p2' }),
      customer({ id: 'cx', ownerUserId: 'p1', tenantId: 'tenant-x' }),
    ],
    policies: [
      { policyId: 'pol1', customerId: 'c1', productName: 'A', endDate: '2030-01-01' },
      { policyId: 'pol2', customerId: 'c2', productName: 'B', endDate: '2030-01-01' },
    ],
    consultations: [consult({ id: 's1', at: '2026-11-18T10:00' }), consult({ id: 's2', at: '2026-11-18T10:00', plannerUserId: 'p2' })],
  };
  const v = (p: Partial<ScheduleViewer>): ScheduleViewer => ({ tenantId: T1, userId: 'p1', role: 'planner', ...p });
  const ids = (viewer: ScheduleViewer) => {
    const s = filterVisibleScheduleSources(viewer, sources);
    return [s.customers.map((c) => c.id), (s.policies ?? []).map((p) => p.policyId), (s.consultations ?? []).map((c) => c.id)];
  };

  it('설계사는 본인 것만', () => expect(ids(v({}))).toEqual([['c1'], ['pol1'], ['s1']]));
  it('owner·admin 은 같은 테넌트 전체', () => {
    expect(ids(v({ userId: 'boss', role: 'owner' }))).toEqual([['c1', 'c2'], ['pol1', 'pol2'], ['s1', 's2']]);
    expect(ids(v({ userId: 'ad', role: 'admin' }))).toEqual([['c1', 'c2'], ['pol1', 'pol2'], ['s1', 's2']]);
  });
  it('배정 보조는 배정 설계사 것만, 배정 없으면 없음', () => {
    expect(ids(v({ userId: 'a1', role: 'assistant', assignedPlannerIds: ['p2'] }))).toEqual([['c2'], ['pol2'], ['s2']]);
    expect(ids(v({ userId: 'a1', role: 'assistant' }))).toEqual([[], [], []]);
  });
  it('다른 테넌트는 거부', () => {
    expect(canViewScheduleOf(v({ tenantId: 'tenant-x', role: 'owner' }), { tenantId: T1, ownerUserId: 'p1' })).toBe(false);
    expect(ids(v({ tenantId: 'tenant-x' }))).toEqual([['cx'], [], []]);
  });
});

it('종류 7개, 상담이 맨 앞', () => {
  expect(SCHEDULE_KINDS).toHaveLength(7);
  expect(SCHEDULE_KINDS[0]).toBe('consultation');
});
