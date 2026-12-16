// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatKoreanWon } from '@inzent/shared';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { coverageContracts, runAnalysisFromContracts, maskRrn, runAnalysis, SAMPLE_POLICY_TEXT } from '../src/features/coverage-analysis/model/analysis';
import { fakeApi, renderApp, signedIn } from './app-harness';
import type { CustomerSubmission } from '../src/features/unclaimed';

// 고객 제출본 열기(복호화)는 unclaimed 테스트가 본다 — 여기서는 연 결과만 흉내 낸다
const customerData = vi.hoisted(() => ({ value: { kind: 'none' } as unknown }));
vi.mock('../src/features/unclaimed', async (orig) => ({
  ...(await orig<typeof import('../src/features/unclaimed')>()),
  useCustomerSubmission: () => customerData.value,
}));

vi.mock('../src/features/coverage-analysis/model/analysis', async (orig) => {
  const actual = await orig<typeof import('../src/features/coverage-analysis/model/analysis')>();
  return { ...actual, runAnalysis: vi.fn(actual.runAnalysis) };
});

afterEach(cleanup);

const renderCoverage = () => {
  signedIn();
  renderApp('/coverage');
};

describe('/coverage', () => {
  it('사용법 보기는 다이얼로그를 열고 닫는다', () => {
    renderCoverage();
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '사용법 보기' }));
    const dialog = screen.getByRole('dialog', { name: '보장분석 사용법' });
    expect(within(dialog).getByText('영상 준비 중')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: /닫기/ }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('샘플 입력 → 분석 결과와 보장 표가 렌더된다', () => {
    renderCoverage();
    expect(screen.getByText(/저장되지 않습니다/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('증권 텍스트'), { target: { value: SAMPLE_POLICY_TEXT } });
    fireEvent.click(screen.getByRole('button', { name: '분석' }));
    expect(screen.getByRole('heading', { name: '분석 결과' })).toBeTruthy();
    expect(screen.queryByText(/파싱/)).toBeNull();
    // 성공하면 입력이 접힌다
    expect(screen.queryByLabelText('증권 텍스트')).toBeNull();
    expect(screen.getByRole('button', { name: '입력 다시 열기' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: '보장별 분석' })).getAllByRole('row').length).toBeGreaterThan(1);
    expect(screen.getAllByText(/부족|충분/).length).toBeGreaterThan(0);
  });

  it('주민번호 패턴은 앞6+뒤1 만 남기고 가린다', () => {
    expect(maskRrn('홍길동 900101-1234567 계약')).toBe('홍길동 900101-1****** 계약');
  });

  it('입력 표시에서 주민번호 뒷자리가 가려지고, 분석은 원문과 같은 결과를 낸다', () => {
    const rrn = '900101-1234567';
    const text = `${rrn}\n${SAMPLE_POLICY_TEXT}`;
    const expected = runAnalysis(text);
    renderCoverage();
    fireEvent.change(screen.getByLabelText('증권 텍스트'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: '분석' }));
    expect(document.body.textContent).not.toContain('1234567');
    fireEvent.click(screen.getByRole('button', { name: '입력 다시 열기' }));
    const preview = screen.getByLabelText('입력 원문(주민번호 가림)');
    expect(preview.textContent).toContain('900101-*******');
    expect(document.body.textContent).not.toContain('1234567');
    expect(screen.queryByLabelText('증권 텍스트')).toBeNull();
    // 엔진에는 원문이 그대로 전달된다(가림 문자 '*' 없음).
    const calls = vi.mocked(runAnalysis).mock.calls.filter(([t]) => t === text);
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every(([t]) => !t.includes('*'))).toBe(true);
    // 표의 모든 셀이 runAnalysis(원문) 결과와 같다.
    const want = expected.rows
      .filter((r) => r.matchedRiderCount > 0)
      .map((r) => [
        r.standardName,
        formatKoreanWon(r.currentAmount),
        formatKoreanWon(r.recommendedAmount),
        formatKoreanWon(r.shortageAmount),
        r.diagnosis,
      ]);
    expect(want.length).toBeGreaterThan(0);
    const got = within(screen.getByRole('region', { name: '보장별 분석' }))
      .getAllByRole('row')
      .slice(1)
      .map((tr) => Array.from(tr.querySelectorAll('td')).map((td) => td.textContent));
    expect(got).toEqual(want);
    // 가입 특약(원문명·금액)도 같다.
    const parsed = screen.getByRole('region', { name: '가입내역' }).textContent ?? '';
    for (const r of expected.policies[0]!.riders) {
      expect(parsed).toContain(maskRrn(r.originalRawName));
      expect(parsed).toContain(formatKoreanWon(r.coverageAmount));
    }
    fireEvent.click(screen.getByRole('button', { name: '수정' }));
    expect((screen.getByLabelText('증권 텍스트') as HTMLTextAreaElement).value).toBe(text);
  });
});

const contract = (o: Record<string, unknown> = {}) => ({
  kind: 'flat',
  insurerName: '가나생명',
  productName: '(무)가나건강보험',
  policyNumber: '2023****',
  contractor: null,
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
  riders: [{ name: '일반암진단금', amount: 30000000, type: '진단', status: '정상', insured: '최*해', isSelf: true }],
  ...o,
});
const v3 = (contracts: unknown[]): CustomerSubmission =>
  ({
    kind: 'ok',
    fileId: 'f1',
    submission: {
      version: 3,
      fetchedAt: '2026-12-08T01:00:00.000Z',
      medical: { lists: [], range: { from: '2021-12-08', to: '2026-12-08' } },
      insurance: { policies: [], payments: null, skipped: { notInsured: 0, unmatchedRiders: 0 }, contracts, statistics: [] },
    },
  }) as never;

describe('/coverage?customer=<id>', () => {
  const open = (data: unknown) => {
    customerData.value = data;
    signedIn();
    fakeApi({ 'GET /v1/customers/c1': () => [200, { id: 'c1', name: '최손해' }] });
    renderApp('/coverage?customer=c1');
  };

  it('고객 조회 결과의 정상 계약으로 붙여 넣기 없이 분석한다(해지 계약은 합계에 없음)', async () => {
    open(
      v3([
        contract(),
        contract({
          productName: '(무)해지보험',
          status: '해지',
          active: false,
          riders: [{ name: '일반암진단금', amount: 50000000, type: '진단', status: '해지', insured: '최*해', isSelf: true }],
        }),
      ]),
    );
    expect(await screen.findByText('최손해 · 내보험다보여 2026-12-08 조회 결과')).toBeTruthy();
    expect(screen.getByRole('heading', { name: '분석 결과' })).toBeTruthy();
    expect(screen.queryByLabelText('증권 텍스트')).toBeNull();
    const table = within(screen.getByRole('region', { name: '가입내역' }));
    expect(screen.getByRole('region', { name: '가입내역' }).textContent).toContain('일반암진단금');
    expect(table.queryByText(formatKoreanWon(50000000))).toBeNull();
    // 가입내역은 [가입내역] 탭처럼 증권마다 카드 하나
    const card = within(table.getByRole('listitem', { name: '(무)가나건강보험' }));
    expect(card.getByText('유지')).toBeTruthy();
    expect(card.getByRole('list', { name: '특약' })).toBeTruthy();
  });

  it('조회가 없으면 안내하고 붙여 넣기 입력을 그대로 둔다', async () => {
    open({ kind: 'none' });
    expect(await screen.findByText('고객 링크로 조회하면 붙여 넣기 없이 분석합니다.')).toBeTruthy();
    expect(screen.getByLabelText('증권 텍스트')).toBeTruthy();
  });
});

it('분석에서 제외할 타인 피보험 계약이 동명 본인 증권을 지우지 않는다', () => {
  const saved = {
    productName: '예시 보험',
    insurerName: '가상A',
    policyNumber: 'A1',
    premiumKrw: 10000,
    contractDate: '2024-01-01',
    contractStatus: 'existing' as const,
    keepStatus: 'in_force' as const,
    riders: [{ name: '일반암진단비', category: '암진단비', amountKrw: 10000000 }],
  };
  const today = '2026-11-01';
  const base = coverageContracts([], [saved], today);
  expect(runAnalysisFromContracts(base, 'C').policies.length).toBe(1);
  const other = {
    ...base[0]!,
    policyNumber: 'B9',
    insuredIsSelf: false,
    riders: base[0]!.riders.map((r) => ({ ...r, isSelf: false })),
  };
  const both = coverageContracts([other], [saved], today);
  expect(runAnalysisFromContracts(both, 'C').policies.length).toBe(1);
  const own = base[0]!;
  expect(coverageContracts([own], [saved], today)).toHaveLength(1);
  expect(coverageContracts([{ ...own, policyNumber: 'B9' }], [saved], today)).toHaveLength(2);
  expect(coverageContracts([{ ...own, insurerName: '다른회사' }], [saved], today)).toHaveLength(2);
  const masked = coverageContracts([{ ...own, policyNumber: 'A***' }], [saved], today);
  expect(masked).toHaveLength(2);
  expect(runAnalysisFromContracts(masked, 'C').warnings[0]).toContain('중복');
});
