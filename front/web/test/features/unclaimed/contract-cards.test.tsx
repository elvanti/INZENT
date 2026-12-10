// @vitest-environment jsdom
// 고객 상세 [가입내역] 탭의 가진 보험 카드. 값은 모두 가짜.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { InsuranceContract } from '@inzent/shared';
import { ContractCards } from '../../../src/features/unclaimed/components/ContractCards';
import type { UnclaimedSubmission } from '../../../src/features/unclaimed/model/customerFlow';
import type { CustomerSubmission } from '../../../src/features/unclaimed/useCustomerSubmission';

afterEach(cleanup);

const contract = (o: Partial<InsuranceContract> = {}): InsuranceContract => ({
  kind: 'flat',
  insurerName: '가나생명',
  productName: '(무)가나건강보험',
  policyNumber: '2023****',
  contractor: '김*천',
  status: '정상',
  active: true,
  startDate: '2023-04-12',
  endDate: '2068-04-12',
  premium: 52300,
  paymentCycle: '월납',
  paymentPeriod: '20년',
  monthlyPremium: 52300,
  renewal: false,
  insuredIsSelf: true,
  riders: [{ name: '질병수술비', amount: 300000, type: '수술', status: '정상', insured: '김*천', isSelf: true }],
  ...o,
});
const v3 = (contracts: InsuranceContract[]): CustomerSubmission => ({
  kind: 'ok',
  fileId: 'f1',
  submission: {
    version: 3,
    fetchedAt: '2026-12-08T01:00:00.000Z',
    medical: { lists: [], range: { from: '2021-12-08', to: '2026-12-08' } },
    insurance: { policies: [], payments: null, skipped: { notInsured: 0, unmatchedRiders: 0 }, contracts, statistics: [] },
  } satisfies UnclaimedSubmission,
});
const show = (data: CustomerSubmission) =>
  render(
    <MemoryRouter>
      <ContractCards customerId="c1" data={data} />
    </MemoryRouter>,
  );

describe('ContractCards', () => {
  it('정상 계약은 카드로, 해지는 접힌 묶음에', () => {
    show(v3([contract(), contract({ productName: '(무)해지보험', status: '해지', active: false })]));
    const live = screen.getByRole('list', { name: '정상 계약' });
    expect(within(live).getByRole('listitem', { name: '가나생명 (무)가나건강보험' })).toBeTruthy();
    expect(within(live).queryByText('(무)해지보험')).toBeNull();
    expect(screen.getByText('해지·만기 계약 1건')).toBeTruthy();
    expect(screen.getByRole('listitem', { name: '가나생명 (무)해지보험' })).toBeTruthy();
  });

  it('머리말: 조회일·정상 건수·월 보험료 합계(정상·본인·보험료 있는 계약만)', () => {
    show(
      v3([
        contract(),
        contract({ productName: '(무)연납보험', monthlyPremium: 100000, premium: 1200000, paymentCycle: '연납' }),
        contract({ productName: '(무)자녀보험', insuredIsSelf: false, riders: [] }),
        contract({ productName: '(무)실손', kind: 'silson', premium: null, monthlyPremium: null, paymentCycle: null }),
        contract({ productName: '(무)해지', status: '해지', active: false }),
      ]),
    );
    expect(screen.getByText('가진 보험 · 내보험다보여 2026-12-08 조회 · 정상 4건 · 월 보험료 합계 152,300원')).toBeTruthy();
  });

  it('만기일을 모르면(종신 표시 없음) 종신이 아니라 만기일 모름', () => {
    show(v3([contract({ endDate: null })]));
    const card = screen.getByRole('listitem', { name: '가나생명 (무)가나건강보험' });
    expect(within(card).getByText('2023-04-12 ~ 만기일 모름')).toBeTruthy();
  });
  it('카드: 보장 기간·보험료·납입기간·특약 줄', () => {
    show(v3([contract({ endDate: null, lifetime: true })]));
    const card = screen.getByRole('listitem', { name: '가나생명 (무)가나건강보험' });
    expect(within(card).getByText('2023-04-12 ~ 종신')).toBeTruthy();
    expect(within(card).getByText('월 52,300원 · 월납 · 20년납')).toBeTruthy();
    expect(within(card).getByText('질병수술비 · 300,000원')).toBeTruthy();
    expect(within(card).getByText('정상')).toBeTruthy();
  });

  it('주기를 모르면 보험료 정보 없음, N개월납은 월로 적지 않고, 납입기간에 납이 두 번 붙지 않는다', () => {
    show(
      v3([
        contract({ productName: '(무)주기없음', paymentCycle: null, monthlyPremium: null }),
        contract({ productName: '(무)분기', premium: 150000, paymentCycle: '3개월납', monthlyPremium: 50000, paymentPeriod: '20년납' }),
      ]),
    );
    expect(within(screen.getByRole('listitem', { name: '가나생명 (무)주기없음' })).getByText('보험료 정보 없음')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: '가나생명 (무)분기' })).getByText('150,000원 · 3개월납 · 20년납')).toBeTruthy();
  });

  it('만기·소멸된 특약은 줄에 상태를 붙인다', () => {
    show(v3([contract({ riders: [{ name: '암진단비', amount: 30000000, type: '진단', status: '만기', insured: '김*천', isSelf: true }] })]));
    expect(screen.getByText('암진단비 · 30,000,000원 · 만기')).toBeTruthy();
  });

  it('특약이 6개 이상이면 5줄과 더 보기', () => {
    const riders = Array.from({ length: 7 }, (_, i) => ({
      name: `특약${i + 1}`,
      amount: 1000,
      type: '진단',
      status: '정상',
      insured: '김*천',
      isSelf: true,
    }));
    show(v3([contract({ riders })]));
    expect(screen.getByText('특약5 · 1,000원')).toBeTruthy();
    expect(screen.queryByText('특약6 · 1,000원')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '특약 2개 더 보기' }));
    expect(screen.getByText('특약7 · 1,000원')).toBeTruthy();
  });

  it('피보험자 다름 배지, 실손은 보험료 정보 없음', () => {
    show(
      v3([
        contract({ productName: '(무)자녀보험', insuredIsSelf: false }),
        contract({ productName: '(무)실손', kind: 'silson', premium: null, monthlyPremium: null, paymentCycle: null, paymentPeriod: null }),
      ]),
    );
    expect(within(screen.getByRole('listitem', { name: '가나생명 (무)자녀보험' })).getByText('피보험자 다름')).toBeTruthy();
    expect(within(screen.getByRole('listitem', { name: '가나생명 (무)실손' })).getByText('보험료 정보 없음')).toBeTruthy();
  });

  it('옛 제출본이면 다시 조회 안내, 없으면 링크 조회 안내', () => {
    const v2: CustomerSubmission = {
      kind: 'ok',
      fileId: 'f1',
      submission: {
        version: 2,
        fetchedAt: '',
        medical: { lists: [], range: { from: '', to: '' } },
        insurance: { policies: [], payments: null, skipped: { notInsured: 0, unmatchedRiders: 0 } },
      },
    };
    show(v2);
    expect(screen.getByText('다시 조회하면 가진 보험이 보입니다.')).toBeTruthy();
    cleanup();
    show({ kind: 'none' });
    expect(screen.getByText('고객 링크로 조회하면 가진 보험이 여기에 나옵니다.')).toBeTruthy();
    // 메뉴에 보장분석이 없어 조회 결과가 없어도 붙여 넣기 분석으로 가는 길을 둔다
    expect(screen.getByRole('link', { name: '증권 글을 붙여 넣어 보장분석 →' }).getAttribute('href')).toBe('/coverage');
  });

  it('보장분석 링크는 그 고객 조회 결과로 간다', () => {
    show(v3([contract()]));
    expect(screen.getByRole('link', { name: '이 조회 결과로 보장분석 →' }).getAttribute('href')).toBe('/coverage?customer=c1');
  });
});
