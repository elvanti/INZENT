// @vitest-environment jsdom
// 고객 상세 조회 결과 카드(시안 08 고객 상세-01): 알릴의무 항목·카드, 미청구 금액 글자
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { DisclosureReport } from '@yuzu/shared';
import { DisclosureCard } from '../../../src/features/disclosure';
import { disclosureItemsOf } from '../../../src/features/unclaimed';
import { manwon } from '../../../src/features/unclaimed/model/amount';

afterEach(cleanup);

const disease = (over: Record<string, unknown>) => ({
  kcd: 'X00',
  kcds: [],
  firstDate: '2025-01-01',
  providers: [],
  outpatientVisits: 0,
  inpatientStays: [],
  surgeries: [],
  exams: [],
  medications: [],
  visits: [],
  majorDisease: null,
  line: '',
  ...over,
});
const q = (id: string, findings: { groupKey: string; verdict: 'disclose' | 'check' | 'skip' }[]) => ({
  id,
  product: '표준체',
  label: id,
  from: '2021-12-08',
  to: '2026-12-08',
  answer: '예',
  notes: [],
  findings: findings.map((f) => ({ ...f, kcd: f.groupKey, diseaseName: f.groupKey, reasons: [] })),
});
// 담석: 3개월 질문은 확인, 5년 질문은 고지 → 더 무거운 고지(5년 질문). 요통: 5년 질문 확인. 감기: 해당없음(빠짐)
const REPORT = {
  referenceDate: '2026-12-08',
  dataFrom: '2021-12-08',
  dataTo: '2026-12-08',
  standard: [
    q('S1', [{ groupKey: 'K80', verdict: 'check' }]),
    q('S4', [
      { groupKey: 'K80', verdict: 'disclose' },
      { groupKey: 'M54', verdict: 'check' },
      { groupKey: 'J00', verdict: 'skip' },
    ]),
  ],
  simplified: [q('E2', [{ groupKey: 'K80', verdict: 'disclose' }])],
  diseases: [
    disease({
      groupKey: 'K80',
      diseaseName: '담석',
      inpatientStays: [{ date: '2026-03-06', days: 5, provider: '가나병원' }],
      surgeries: [{ date: '2026-03-07', provider: '가나병원', name: '복강경하 담낭절제술', level: 'surgery' }],
      lastDate: '2026-03-10',
    }),
    disease({ groupKey: 'M54', diseaseName: '요통', outpatientVisits: 4, lastDate: '2025-09-15' }),
    disease({ groupKey: 'J00', diseaseName: '감기', outpatientVisits: 1, lastDate: '2026-11-01' }),
  ],
  excluded: [],
  warnings: [],
  options: {},
} as unknown as DisclosureReport;

describe('알릴의무 항목', () => {
  it('질병 묶음마다 한 항목: 가장 무거운 판정과 그 질문, 입원 날수·수술을 제목에(해당없음은 뺀다)', () => {
    expect(disclosureItemsOf(REPORT)).toEqual([
      { groupKey: 'K80', verdict: 'disclose', title: '담석 입원 5일, 수술', date: '2026-03-10', hint: '5년 이내 입원·수술 질문' },
      { groupKey: 'M54', verdict: 'check', title: '요통 통원', date: '2025-09-15', hint: '치료가 이어졌는지 물어보세요' },
    ]);
  });

  it('카드: 건수·5년 막대 번호·항목 둘(알려야 해요/고객에게 확인)·참고 문구, [전체 질문 보기]', () => {
    const onOpenAll = vi.fn();
    render(
      <div data-control-look="soft">
        <DisclosureCard
          data={{ kind: 'loading' }}
          judgement={{ kind: 'ok', report: REPORT, items: disclosureItemsOf(REPORT) }}
          onOpenAll={onOpenAll}
        />
      </div>,
    );
    const card = screen.getByRole('region', { name: /^알릴의무\s*2건$/ });
    expect(within(card).getByRole('img', { name: '최근 5년 진료 위치' }).textContent).toBe('12');
    const items = within(card).getAllByRole('listitem');
    expect(items.map((i) => within(i).getByText(/알려야 해요|고객에게 확인/).textContent)).toEqual([
      '알려야 해요',
      '고객에게 확인',
    ]);
    expect(within(items[0]!).getByText('2026.03.10')).toBeTruthy();
    expect(within(items[0]!).getByText('5년 이내 입원·수술 질문')).toBeTruthy();
    expect(within(card).getByText(/참고용 결과예요/)).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '전체 질문 보기' }));
    expect(onOpenAll).toHaveBeenCalledOnce();
  });

  it('카드: 예전 형식 제출본·제출본 없음은 안내만(건수 없음)', () => {
    const { rerender } = render(<DisclosureCard data={{ kind: 'none' }} judgement={null} onOpenAll={() => {}} />);
    expect(screen.getByRole('region', { name: '알릴의무' }).textContent).toContain('PDF나 직접 입력으로도');
    rerender(<DisclosureCard data={{ kind: 'loading' }} judgement={{ kind: 'old' }} onOpenAll={() => {}} />);
    expect(screen.getByRole('region', { name: '알릴의무' }).textContent).toContain('예전 형식 조회 결과라');
  });
});

describe('미청구 금액 글자', () => {
  it('만 원 단위로 반올림, 만 원이 안 되면 원 단위', () => {
    expect(manwon(482_300)).toBe('48만원');
    expect(manwon(12_345_678)).toBe('1,235만원');
    expect(manwon(9_800)).toBe('9,800원');
    expect(manwon(0)).toBe('0원');
  });
});
