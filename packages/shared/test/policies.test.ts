import { describe, expect, it } from 'vitest';
import {
  POLICY_END_TERM_CODES,
  POLICY_PAYMENT_TERM_CODES,
  parsePolicyPremium,
  parsePolicyTerm,
  policyTermLabel,
} from '../src/policies/terms.js';
import { addYearsToDate, policyMaturityDate, policyPaymentEndDate } from '../src/policies/dates.js';
import { validatePolicyInput, type PolicyInput } from '../src/policies/validate.js';
import { summarizeCustomerPolicies, type PolicyRow } from '../src/policies/summary.js';
import { summarizeCustomerPolicies as rootSummary } from '../src/index.js';

describe('기간 코드', () => {
  it('만기 1~30년·50~100세·종신·직접입력, 납입은 일시납·전기납 추가', () => {
    expect(POLICY_END_TERM_CODES).toHaveLength(30 + 51 + 2);
    expect(POLICY_PAYMENT_TERM_CODES).toHaveLength(30 + 51 + 3);
    expect(POLICY_END_TERM_CODES).toContain('a100');
    expect(POLICY_PAYMENT_TERM_CODES).toContain('lump');
    expect(POLICY_END_TERM_CODES).not.toContain('lump');
  });
  it('파싱·라벨', () => {
    expect(parsePolicyTerm('y20')).toEqual({ kind: 'years', n: 20 });
    expect(parsePolicyTerm('a80')).toEqual({ kind: 'age', n: 80 });
    expect(parsePolicyTerm('whole')).toEqual({ kind: 'whole' });
    expect(parsePolicyTerm('lump')).toEqual({ kind: 'lump' });
    expect(parsePolicyTerm('full')).toEqual({ kind: 'full' });
    expect(parsePolicyTerm('custom')).toEqual({ kind: 'custom' });
    for (const bad of ['y0', 'y31', 'a49', 'a101', 'y', 'x10', '', 'y07']) expect(parsePolicyTerm(bad), bad).toBeNull();
    expect(policyTermLabel('y20')).toBe('20년');
    expect(policyTermLabel('a80')).toBe('80세');
    expect(policyTermLabel('whole')).toBe('종신');
    expect(policyTermLabel('full')).toBe('전기납');
  });
});

describe('parsePolicyPremium', () => {
  it('콤마·원·만·천 표기를 원 단위 정수로', () => {
    expect(parsePolicyPremium('55,000')).toBe(55000);
    expect(parsePolicyPremium('55000원')).toBe(55000);
    expect(parsePolicyPremium('5.5만')).toBe(55000);
    expect(parsePolicyPremium('12만 3천')).toBe(123000);
    expect(parsePolicyPremium('12만3천원')).toBe(123000);
    expect(parsePolicyPremium('0')).toBe(0);
    expect(parsePolicyPremium(98000)).toBe(98000);
  });
  it('음수·소수 원·빈 값·글자는 null', () => {
    for (const bad of ['-5000', '1.5', '', '많이', '5만원쯤', -1, 1.5, Number.NaN]) expect(parsePolicyPremium(bad as never), String(bad)).toBeNull();
  });
});

describe('만기일·납입 종료일', () => {
  it('addYearsToDate: 2월 29일 + 평년은 2월 28일', () => {
    expect(addYearsToDate('2024-02-29', 1)).toBe('2025-02-28');
    expect(addYearsToDate('2024-02-29', 4)).toBe('2028-02-29');
    expect(addYearsToDate('2026-13-01', 1)).toBeNull();
  });
  it('N년 = 계약일 + N년, N세 = 피보험자가 N세 되는 생일, 종신 = null', () => {
    const p = { contractDate: '2020-03-15', endTermCode: 'y20', paymentTermCode: 'y10' };
    expect(policyMaturityDate(p, null)).toBe('2040-03-15');
    expect(policyPaymentEndDate(p, null)).toBe('2030-03-15');
    expect(policyMaturityDate({ ...p, endTermCode: 'a80' }, '1985-07-01')).toBe('2065-07-01');
    expect(policyMaturityDate({ ...p, endTermCode: 'a80' }, null)).toBeNull();
    expect(policyMaturityDate({ ...p, endTermCode: 'whole' }, null)).toBeNull();
    expect(policyMaturityDate({ ...p, endTermCode: 'custom' }, null)).toBeNull();
  });
  it('일시납 = 계약일, 전기납 = 만기일, 계약일 없으면 null', () => {
    expect(policyPaymentEndDate({ contractDate: '2020-03-15', endTermCode: 'y20', paymentTermCode: 'lump' }, null)).toBe('2020-03-15');
    expect(policyPaymentEndDate({ contractDate: '2020-03-15', endTermCode: 'y20', paymentTermCode: 'full' }, null)).toBe('2040-03-15');
    expect(policyMaturityDate({ contractDate: null, endTermCode: 'y20', paymentTermCode: 'y10' }, null)).toBeNull();
  });
});


const NOW = '2026-11-18T10:00';
const INPUT: PolicyInput = {
  customerId: 'c1',
  insurerId: 3,
  line: 'non_life',
  productName: '무배당 건강보험',
  policyNumber: 'A-123',
  contractorCustomerId: 'c1',
  contractorName: null,
  insuredCustomerId: 'c1',
  insuredName: null,
  premium: '55,000',
  contractDate: '2020-03-15',
  endTermCode: 'a80',
  endTermText: null,
  paymentTermCode: 'y20',
  paymentTermText: null,
};
const CTX = {
  tenantId: 'T1',
  now: NOW,
  insurers: [{ id: 3, active: true }, { id: 4, active: false }],
  customers: [
    { id: 'c1', tenantId: 'T1', deletedAt: null, birthDate: '1985-07-01' },
    { id: 'gone', tenantId: 'T1', deletedAt: '2026-01-01T00:00', birthDate: null },
    { id: 'other', tenantId: 'T2', deletedAt: null, birthDate: null },
  ],
  existing: [] as { id: string; customerId: string; insurerId: number | null; policyNumber: string | null; deletedAt: string | null }[],
};
const v = (over: Partial<PolicyInput> = {}, ctx = CTX) => validatePolicyInput({ ...INPUT, ...over }, ctx);
const codes = (r: ReturnType<typeof v>) => (r.ok ? [] : r.issues.map((i) => i.code));

describe('validatePolicyInput', () => {
  it('정상 입력 → 저장할 값(보험료 원 단위, 증권번호 trim)', () => {
    const r = v({ policyNumber: ' A-123 ' });
    expect(r.ok).toBe(true);
    expect(r.ok && r.value).toMatchObject({ premiumKrw: 55000, policyNumber: 'A-123', productName: '무배당 건강보험' });
  });
  it('필수·형식: 상품명·보험료·계약일·코드·업권', () => {
    expect(codes(v({ productName: '  ' }))).toContain('product_required');
    expect(codes(v({ productName: '가'.repeat(201) }))).toContain('product_too_long');
    expect(codes(v({ premium: '-1' }))).toContain('bad_premium');
    expect(codes(v({ contractDate: '2026-02-30' }))).toContain('bad_date');
    expect(codes(v({ contractDate: '2026-11-19' }))).toContain('future_date');
    expect(codes(v({ endTermCode: 'y31' }))).toContain('bad_term');
    expect(codes(v({ paymentTermCode: 'whole' }))).toContain('bad_term');
    expect(codes(v({ endTermCode: 'custom', endTermText: '' }))).toContain('term_text_required');
    expect(codes(v({ line: 'car' as never }))).toContain('bad_line');
  });
  it('보험사: 없으면 통과(미지정), 비활성·모르는 ID는 오류', () => {
    expect(v({ insurerId: null }).ok).toBe(true);
    expect(codes(v({ insurerId: 4 }))).toContain('bad_insurer');
    expect(codes(v({ insurerId: 99 }))).toContain('bad_insurer');
  });
  it('납입 기간이 만기보다 길면 오류(같은 단위, 나이·년 혼합은 생년월일로)', () => {
    expect(codes(v({ endTermCode: 'y20', paymentTermCode: 'y30' }))).toContain('payment_exceeds_end');
    expect(codes(v({ endTermCode: 'a60', paymentTermCode: 'a65' }))).toContain('payment_exceeds_end');
    // 1985생, 2020 계약: a60 = 2045-07-01, y30 = 2050-03-15 → 초과
    expect(codes(v({ endTermCode: 'a60', paymentTermCode: 'y30' }))).toContain('payment_exceeds_end');
    expect(v({ endTermCode: 'a80', paymentTermCode: 'y20' }).ok).toBe(true);
    expect(v({ endTermCode: 'y20', paymentTermCode: 'full' }).ok).toBe(true);
    expect(codes(v({ endTermCode: 'y10', paymentTermCode: 'y10' }))).toEqual([]);
  });
  it('계약자·피보험자: 고객이면 같은 테넌트·삭제 안 됨, 아니면 이름 필요', () => {
    expect(codes(v({ insuredCustomerId: 'gone' }))).toContain('bad_customer');
    expect(codes(v({ contractorCustomerId: 'other' }))).toContain('bad_customer');
    expect(codes(v({ contractorCustomerId: null, contractorName: ' ' }))).toContain('party_required');
    expect(v({ contractorCustomerId: null, contractorName: '박도윤' }).ok).toBe(true);
    expect(codes(v({ customerId: 'gone' }))).toContain('bad_customer');
  });
  it('같은 고객·보험사·증권번호(삭제 안 된 것) 중복 거부, 수정 중인 자기 자신은 제외', () => {
    const existing = [{ id: 'p1', customerId: 'c1', insurerId: 3, policyNumber: 'a-123', deletedAt: null }];
    expect(codes(v({}, { ...CTX, existing }))).toContain('duplicate');
    expect(v({}, { ...CTX, existing: [{ ...existing[0]!, deletedAt: NOW }] }).ok).toBe(true);
    expect(validatePolicyInput(INPUT, { ...CTX, existing, editingId: 'p1' }).ok).toBe(true);
  });
  it('now 오류는 RangeError', () => {
    expect(() => v({}, { ...CTX, now: 'x' })).toThrow(RangeError);
  });
});

const row = (over: Partial<PolicyRow> = {}): PolicyRow => ({
  id: 'p1',
  customerId: 'c1',
  productName: '건강보험',
  premiumKrw: 55000,
  contractDate: '2020-03-15',
  endTermCode: 'a80',
  paymentTermCode: 'y20',
  insuredBirthDate: '1985-07-01',
  deletedAt: null,
  ...over,
});

describe('summarizeCustomerPolicies', () => {
  it('상태: 납입 중·납입 완료·만기·알 수 없음, 월 보험료 합계는 납입 중만', () => {
    const s = summarizeCustomerPolicies(
      [
        row(),
        row({ id: 'p2', paymentTermCode: 'y5', premiumKrw: 30000 }),
        row({ id: 'p3', endTermCode: 'y5', paymentTermCode: 'y5', premiumKrw: 10000 }),
        row({ id: 'p4', endTermCode: 'custom', paymentTermCode: 'custom', premiumKrw: 20000 }),
        row({ id: 'p5', deletedAt: NOW }),
        row({ id: 'p6', paymentTermCode: 'lump', premiumKrw: 5000000 }),
      ],
      NOW,
    );
    expect(Object.fromEntries(s.items.map((i) => [i.id, i.status]))).toEqual({
      p1: 'paying',
      p2: 'paid_up',
      p3: 'matured',
      p4: 'unknown',
      p6: 'paid_up',
    });
    expect(s.monthlyPremiumKrw).toBe(55000);
    expect(s.unknownCount).toBe(1);
  });
  it('만기·납입 종료 당일은 끝난 것으로 보고, 30일 안 만기 표시', () => {
    const s = summarizeCustomerPolicies(
      [row({ contractDate: '2006-11-18', endTermCode: 'y20', paymentTermCode: 'y20' }), row({ id: 'p2', contractDate: '2006-12-10', endTermCode: 'y20', paymentTermCode: 'y10' })],
      NOW,
    );
    expect(s.items.map((i) => [i.id, i.status, i.maturingSoon])).toEqual([
      ['p1', 'matured', false],
      ['p2', 'paid_up', true],
    ]);
  });
  it('루트 export', () => {
    expect(rootSummary([], NOW).items).toEqual([]);
  });
});

describe('리뷰 반영', () => {
  it('비활성 보험사라도 이미 그 보험사로 저장된 증권을 고칠 때는 허용, 새로 고르면 거부', () => {
    const existing = [{ id: 'p9', customerId: 'c1', insurerId: 4, policyNumber: 'Z-1', deletedAt: null }];
    expect(validatePolicyInput({ ...INPUT, insurerId: 4, policyNumber: 'Z-1' }, { ...CTX, existing, editingId: 'p9' }).ok).toBe(true);
    expect(codes(validatePolicyInput({ ...INPUT, insurerId: 4 }, { ...CTX, existing, editingId: 'p1' }))).toContain('bad_insurer');
  });
  it('보험료 숫자 사이 공백은 오타로 보고 거부(조용히 붙이지 않음)', () => {
    expect(parsePolicyPremium('1 2')).toBeNull();
    expect(parsePolicyPremium('5 5000')).toBeNull();
    expect(parsePolicyPremium(' 55,000 원 ')).toBe(55000);
    expect(parsePolicyPremium('12 만 3 천')).toBe(123000);
  });
});
