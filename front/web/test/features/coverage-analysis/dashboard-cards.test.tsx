// @vitest-environment jsdom
// 고객 상세 조회 결과의 가입내역 도넛·부족한 보장 카드(시안 08 고객 상세-01)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { CarContract, CoverageAnalysisRow, InsuranceContract } from '@yuzu/shared';
import { CoverageGapCard, PoliciesCard, policyRowsOf, type SavedPolicyRowSource } from '../../../src/features/coverage-analysis';

afterEach(cleanup);

const contract = (over: Partial<InsuranceContract>): InsuranceContract => ({
  kind: 'flat',
  insurerName: '가나손해보험',
  productName: '가나 종합보험',
  policyNumber: 'A0001',
  contractor: null,
  status: '정상',
  active: true,
  startDate: '2020-01-01',
  endDate: '2051-03-01',
  premium: 88_000,
  paymentCycle: '월납',
  paymentPeriod: '20년',
  monthlyPremium: 88_000,
  renewal: false,
  insuredIsSelf: true,
  riders: [],
  ...over,
});
const saved = (over: Partial<SavedPolicyRowSource>): SavedPolicyRowSource => ({
  id: 's1',
  insurerName: '다라생명',
  productName: '다라 건강보험',
  policyNumber: null,
  premiumKrw: 52_300,
  contractStatus: 'existing',
  keepStatus: 'in_force',
  maturityDate: '2068-04-12',
  ...over,
});
const car: CarContract = {
  insurerName: '마바손해보험',
  productName: '마바 자동차보험',
  policyNumber: 'C0001',
  carName: null,
  carNo: null,
  contractor: null,
  status: '정상',
  active: true,
  startDate: '2026-01-01',
  endDate: '2027-01-01',
  premium: 1_200_000,
  paymentCycle: '연납',
  coverages: [],
};

describe('가입내역 줄', () => {
  it('조회 계약 + 저장한 증권(같은 계약·신규 제안은 뺀다), 정상 계약이 보험료 큰 순으로 먼저·색 차례, 정상 아닌 것은 회색', () => {
    const rows = policyRowsOf(
      [
        contract({}),
        contract({ productName: '사아 실손의료비', insurerName: '사아화재', policyNumber: 'B1', monthlyPremium: 14_400, endDate: '2035-01-01' }),
        contract({ productName: '자차 암보험', insurerName: '자차생명', policyNumber: 'D1', active: false, status: '실효', monthlyPremium: 30_000 }),
      ],
      null,
      [
        saved({}),
        saved({ id: 's2', productName: '제안 상품', contractStatus: 'planned' }),
        // 보험사·온전한 증권번호가 같은 조회 계약이 있으면 뺀다
        saved({ id: 's3', insurerName: '가나손해보험', productName: '가나 종합보험(증권)', policyNumber: 'A-0001' }),
      ],
    );
    expect(rows.map((r) => [r.name, r.monthly, r.color, r.status, r.until])).toEqual([
      ['가나 종합보험', 88_000, '1', null, '2051.03 만기'],
      ['다라 건강보험', 52_300, '3', null, '2068.04 만기'],
      ['사아 실손의료비', 14_400, '4', null, '2035.01 만기'],
      ['자차 암보험', null, 'muted', '실효', '2051.03 만기'],
    ]);
  });

  it('자동차보험은 연납 ÷12 로 월 보험료를 잡고, 누르면 자동차보험 화면을 연다', () => {
    const rows = policyRowsOf(null, [car], []);
    expect(rows[0]).toMatchObject({ name: '마바 자동차보험', monthly: 100_000, car: true });
    const onOpen = vi.fn();
    render(<PoliciesCard rows={rows} loading={false} onAdd={() => {}} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: /마바 자동차보험/ }));
    expect(onOpen).toHaveBeenCalledWith('car');
  });

  it('카드: 건수, 월 보험료 도넛(정상 계약 합), 넷까지만 줄로 보이고 나머지는 [N건 더 보기], [증권 추가]', () => {
    const rows = policyRowsOf(
      [1, 2, 3, 4, 5].map((n) => contract({ productName: `상품${n}`, policyNumber: `P${n}`, monthlyPremium: n * 10_000 })),
      null,
      [],
    );
    const onAdd = vi.fn();
    const onOpen = vi.fn();
    render(<PoliciesCard rows={rows} loading={false} onAdd={onAdd} onOpen={onOpen} />);
    const card = screen.getByRole('region', { name: /^가입내역\s*5건$/ });
    expect(within(card).getByRole('img', { name: '월 보험료 150,000원' })).toBeTruthy();
    expect(within(card).getAllByRole('button', { name: /^상품/ }).map((b) => b.textContent)).toHaveLength(4);
    fireEvent.click(within(card).getByRole('button', { name: '1건 더 보기' }));
    expect(onOpen).toHaveBeenCalledWith('policies');
    fireEvent.click(within(card).getByRole('button', { name: '증권 추가' }));
    expect(onAdd).toHaveBeenCalledOnce();
  });
});

const row = (code: string, name: string, current: number, recommended: number): CoverageAnalysisRow => ({
  standardCode: code,
  categoryGroup: 'x',
  standardName: name,
  calcMethod: 'sum' as CoverageAnalysisRow['calcMethod'],
  recommendedAmount: recommended,
  currentAmount: current,
  withRecommendedAmount: current,
  shortageAmount: Math.max(0, recommended - current),
  achievementRate: recommended ? Math.round((current / recommended) * 100) : 0,
  withRecommendedRate: 0,
  diagnosis: current === 0 ? '미가입' : current < recommended ? '부족' : '충분',
  matchedRiderCount: current ? 1 : 0,
});

describe('부족한 보장', () => {
  it('가입했지만 권장보다 적은 보장만 부족액 큰 순으로 넷: 채운 비율·부족액·지금/권장(미가입·충분은 빠진다)', () => {
    const onOpenAll = vi.fn();
    const rows = [
      row('a', '질병 수술비', 300_000, 500_000),
      row('b', '일반암 진단비', 30_000_000, 50_000_000),
      row('c', '상해 수술비', 500_000, 1_000_000),
      row('d', '뇌혈관질환 진단비', 10_000_000, 20_000_000),
      row('e', '골절 진단비', 100_000, 200_000),
      row('f', '사망', 0, 100_000_000),
      row('g', '배상책임', 100_000_000, 100_000_000),
    ];
    render(<CoverageGapCard result={{ policies: [], warnings: [], rows }} loading={false} onOpenAll={onOpenAll} />);
    const card = screen.getByRole('region', { name: /^부족한 보장\s*5개$/ });
    const bars = within(card).getAllByRole('img');
    expect(bars.map((b) => b.getAttribute('aria-label'))).toEqual([
      '일반암 진단비 권장의 60%',
      '뇌혈관질환 진단비 권장의 50%',
      '상해 수술비 권장의 50%',
      '질병 수술비 권장의 60%',
    ]);
    const first = bars[0]!.parentElement!;
    expect(within(first).getByText('2,000만원 부족')).toBeTruthy();
    expect(within(first).getByText('3,000 / 5,000만원')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '보장분석 전체 보기' }));
    expect(onOpenAll).toHaveBeenCalledOnce();
  });

  it('분석할 계약이 없으면 안내만', () => {
    render(<CoverageGapCard result={null} loading={false} onOpenAll={() => {}} />);
    expect(screen.getByRole('region', { name: '부족한 보장' }).textContent).toContain('보장분석이 여기에 나와요');
  });
});
