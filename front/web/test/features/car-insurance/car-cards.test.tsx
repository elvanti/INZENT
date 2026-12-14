// @vitest-environment jsdom
// 고객 상세 [자동차보험] 탭: 내보험다보여 로그인으로 함께 받은 자동차보험 계약. 값은 모두 가짜.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { CarContract, DamoaCar } from '@inzent/shared';
import { CarCards } from '../../../src/features/car-insurance';
import type { UnclaimedSubmission } from '../../../src/features/unclaimed/model/customerFlow';
import type { CustomerSubmission } from '../../../src/features/unclaimed/useCustomerSubmission';

afterEach(cleanup);

const TODAY = new Date('2026-12-09T03:00:00Z');
const car = (o: Partial<CarContract> = {}): CarContract => ({
  insurerName: '다라손해',
  productName: '개인용자동차보험',
  policyNumber: '2026****',
  carName: '가나세단',
  carNo: '12가****',
  contractor: '김*천',
  status: '정상',
  active: true,
  startDate: '2026-03-01',
  endDate: '2027-03-01',
  premium: 853000,
  paymentCycle: '일시납',
  coverages: [{ name: '대인배상Ⅱ', amount: '무한', status: '정상' }],
  ...o,
});
const v3 = (cars?: CarContract[]): CustomerSubmission => ({
  kind: 'ok',
  fileId: 'f1',
  submission: {
    version: 3,
    fetchedAt: '2026-12-08T01:00:00.000Z',
    medical: { lists: [], range: { from: '2021-12-08', to: '2026-12-08' } },
    insurance: {
      policies: [],
      payments: null,
      skipped: { notInsured: 0, unmatchedRiders: 0 },
      contracts: [],
      statistics: [],
      ...(cars ? { cars } : {}),
    },
  } satisfies UnclaimedSubmission,
});
const show = (data: CustomerSubmission) => render(<CarCards data={data} today={TODAY} />);

describe('CarCards', () => {
  it('차명·차량번호·보험사·기간·보험료·담보를 카드로 보인다', () => {
    show(v3([car()]));
    const card = screen.getByRole('listitem', { name: '다라손해 가나세단' });
    expect(within(card).getByText('가나세단 · 12가****')).toBeTruthy();
    expect(within(card).getByText('2026-03-01 ~ 2027-03-01')).toBeTruthy();
    expect(within(card).getByText('853,000원 · 일시납')).toBeTruthy();
    expect(within(card).getByText('대인배상Ⅱ · 무한')).toBeTruthy();
    expect(screen.getByText(/내보험다보여 2026-12-08 조회 · 정상 1건/)).toBeTruthy();
  });

  it('만기가 60일 안이면 남은 날을 알린다(갱신 안내용)', () => {
    show(v3([car({ endDate: '2027-01-08' }), car({ insurerName: '마바화재', endDate: '2027-06-01' })]));
    expect(within(screen.getByRole('listitem', { name: '다라손해 가나세단' })).getByText('만기 30일 전')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: '마바화재 가나세단' })).queryByText(/만기 \d+일 전/)).toBeNull();
  });

  it('해지·만기 계약은 접힌 묶음에, 차명이 없으면 상품명으로', () => {
    show(v3([car(), car({ status: '만기', active: false, carName: null, carNo: null })]));
    expect(screen.getByText('해지·만기 계약 1건')).toBeTruthy();
    expect(screen.getByRole('listitem', { name: '다라손해 개인용자동차보험' })).toBeTruthy();
  });

  it('자동차보험이 없거나, 옛 제출본이거나, 아직 조회 전이면 안내만', () => {
    show(v3([]));
    expect(screen.getByText('내보험다보여에 자동차보험 계약이 없습니다.')).toBeTruthy();
    cleanup();
    show(v3());
    expect(screen.getByText('다시 조회하면 자동차보험이 보입니다.')).toBeTruthy();
    cleanup();
    show({ kind: 'none' });
    expect(screen.getByText('고객 링크로 조회하면 자동차보험이 여기에 나옵니다.')).toBeTruthy();
  });
});

describe('CarCards 보험다모아 갱신 비교', () => {
  const withDamoa = (cars: DamoaCar[]): CustomerSubmission => {
    const d = v3([car()]);
    if (d.kind !== 'ok' || d.submission.version !== 3) throw new Error('v3');
    return { ...d, submission: { ...d.submission, damoa: { cars } } };
  };
  const damoa = (o: Partial<DamoaCar> = {}): DamoaCar => ({
    insurerName: '다라손해',
    insurerCode: '0108',
    carNo: '6*거2**9',
    carName: '가나세단',
    endDate: '2027-01-05',
    calcAble: true,
    coverage: {
      bodily2: '가입',
      property: '5억원',
      selfInjury: '',
      uninsured: '',
      roadside: '',
      ownCar: '가입',
      surchargeBase: '200만원',
      driverRange: '부부한정',
      youngestBirth: null,
    },
    quotes: [
      { insurerName: '마바화재', insurerCode: '0111', premium: 700000, mileageAfter: null, note: null },
      { insurerName: '다라손해', insurerCode: '0108', premium: 750500, mileageAfter: null, note: null },
      { insurerName: '사아해상', insurerCode: '0109', premium: null, mileageAfter: null, note: '계산 불가' },
    ],
    note: null,
    ...o,
  });

  it('기존 담보와 보험사별 갱신 보험료(최저와의 차이)를 보인다', () => {
    show(withDamoa([damoa()]));
    const card = screen.getByRole('listitem', { name: '보험다모아 가나세단 · 6*거2**9' });
    expect(within(card).getByText('갱신 대상')).toBeTruthy();
    expect(within(card).getByText('대물배상 · 5억원')).toBeTruthy();
    expect(within(card).getByText('운전자 범위 · 부부한정')).toBeTruthy();
    const rows = within(within(card).getByRole('table', { name: '갱신 보험료 비교' })).getAllByRole('row');
    expect(rows.map((r) => r.textContent)).toEqual([
      '보험사예상 보험료차이',
      '마바화재700,000원최저',
      '다라손해750,500원+50,500원',
      '사아해상계산 불가',
    ]);
  });

  it('비교하지 못한 차량은 사유를, 차량이 없으면 안내를, 비교 안 한 제출본은 칸을 보이지 않는다', () => {
    show(withDamoa([damoa({ calcAble: false, coverage: null, quotes: null, note: '만기 30일 안에만 갱신 보험료를 비교할 수 있습니다.' })]));
    expect(screen.getByText('만기 30일 안에만 갱신 보험료를 비교할 수 있습니다.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    cleanup();
    show(withDamoa([]));
    expect(screen.getByText('보험다모아에 본인 소유로 등록된 차량이 없습니다.')).toBeTruthy();
    cleanup();
    show(v3([car()]));
    expect(screen.queryByText('갱신 보험료 비교(보험다모아)')).toBeNull();
  });
});
