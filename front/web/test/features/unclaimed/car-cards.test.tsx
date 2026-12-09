// @vitest-environment jsdom
// 고객 상세 [자동차보험] 탭: 내보험다보여 로그인으로 함께 받은 자동차보험 계약. 값은 모두 가짜.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { CarContract } from '@inzent/shared';
import { CarCards } from '../../../src/features/unclaimed/components/CarCards';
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
