// 보험내역 입력 검증(F05). 근거: plan/schema.md app.policy, ref.insurer, 코드 policy_end_term / policy_payment_term.
import { INSURANCE_LINES } from '../templates/dsl.js';
import { kstDate, requireKstTime } from '../time/kst.js';
import { isPolicyDate, policyMaturityDate, policyPaymentEndDate } from './dates.js';
import { POLICY_END_TERM_CODES, POLICY_PAYMENT_TERM_CODES, parsePolicyPremium, parsePolicyTerm } from './terms.js';

export interface PolicyInput {
  customerId: string;
  insurerId: number | null;
  line: string | null;
  productName: string;
  policyNumber: string | null;
  contractorCustomerId: string | null;
  contractorName: string | null;
  insuredCustomerId: string | null;
  insuredName: string | null;
  /** '55,000' · '5.5만' · 숫자 */
  premium: string | number | null;
  contractDate: string | null;
  endTermCode: string | null;
  endTermText: string | null;
  paymentTermCode: string | null;
  paymentTermText: string | null;
}

export interface PolicyIssue {
  code:
    | 'product_required'
    | 'product_too_long'
    | 'bad_premium'
    | 'bad_date'
    | 'future_date'
    | 'bad_term'
    | 'term_text_required'
    | 'payment_exceeds_end'
    | 'bad_line'
    | 'bad_insurer'
    | 'bad_customer'
    | 'party_required'
    | 'duplicate';
  field: string;
  message: string;
}

export interface PolicyValidateContext {
  tenantId: string;
  now: string;
  insurers: { id: number; active: boolean }[];
  customers: { id: string; tenantId: string; deletedAt: string | null; birthDate: string | null }[];
  existing: {
    id: string;
    customerId: string;
    insurerId: number | null;
    policyNumber: string | null;
    deletedAt: string | null;
  }[];
  /** 수정 중인 증권 ID(중복 검사에서 제외) */
  editingId?: string;
}

const blank = (s: string | null | undefined) => !s || !s.trim();
const normNo = (s: string) => s.replace(/[\s-]/g, '').toLowerCase();

export type PolicyValidateResult =
  | {
      ok: true;
      value: Omit<PolicyInput, 'premium'> & { premiumKrw: number | null };
    }
  | { ok: false; issues: PolicyIssue[] };

export function validatePolicyInput(input: PolicyInput, ctx: PolicyValidateContext): PolicyValidateResult {
  const today = kstDate(requireKstTime(ctx.now));
  const issues: PolicyIssue[] = [];
  const add = (code: PolicyIssue['code'], field: string, message: string) => issues.push({ code, field, message });
  const usable = (id: string) => ctx.customers.find((c) => c.id === id && c.tenantId === ctx.tenantId && !c.deletedAt);

  const productName = input.productName?.trim() ?? '';
  if (!productName) add('product_required', 'productName', '상품명을 입력하세요.');
  else if (productName.length > 200) add('product_too_long', 'productName', '상품명은 200자까지입니다.');

  let premiumKrw: number | null = null;
  if (input.premium !== null && input.premium !== '') {
    premiumKrw = parsePolicyPremium(input.premium);
    if (premiumKrw === null) add('bad_premium', 'premium', '보험료는 0 이상 원 단위 금액입니다(예: 55,000 · 5.5만).');
  }

  if (input.contractDate !== null && input.contractDate !== '') {
    if (!isPolicyDate(input.contractDate)) add('bad_date', 'contractDate', '계약일을 읽을 수 없습니다.');
    else if (input.contractDate > today) add('future_date', 'contractDate', '계약일이 미래입니다.');
  }

  if (input.line !== null && !(INSURANCE_LINES as readonly string[]).includes(input.line))
    add('bad_line', 'line', '알 수 없는 업권입니다.');
  // 비활성 보험사(합병 등)는 새로 고를 수 없지만, 이미 그 보험사로 저장된 증권을 고칠 때는 허용한다.
  const keepsStoredInsurer =
    ctx.editingId !== undefined && ctx.existing.some((p) => p.id === ctx.editingId && p.insurerId === input.insurerId);
  if (
    input.insurerId !== null &&
    !keepsStoredInsurer &&
    !ctx.insurers.some((i) => i.id === input.insurerId && i.active)
  )
    add('bad_insurer', 'insurerId', '고를 수 없는 보험사입니다.');

  for (const [code, text, list, field] of [
    [input.endTermCode, input.endTermText, POLICY_END_TERM_CODES, 'endTermCode'],
    [input.paymentTermCode, input.paymentTermText, POLICY_PAYMENT_TERM_CODES, 'paymentTermCode'],
  ] as const) {
    if (code === null) continue;
    if (!list.includes(code)) add('bad_term', field, '알 수 없는 기간 코드입니다.');
    else if (code === 'custom' && blank(text)) add('term_text_required', field, '직접입력을 골랐으면 기간을 적으세요.');
  }

  if (!usable(input.customerId)) add('bad_customer', 'customerId', '고를 수 없는 고객입니다(삭제·다른 조직).');
  for (const [id, name, field] of [
    [input.contractorCustomerId, input.contractorName, 'contractor'],
    [input.insuredCustomerId, input.insuredName, 'insured'],
  ] as const) {
    if (id) {
      if (!usable(id)) add('bad_customer', field, '고를 수 없는 고객입니다(삭제·다른 조직).');
    } else if (blank(name)) {
      add('party_required', field, '고객을 고르거나 이름을 입력하세요.');
    }
  }

  // 납입 기간 > 만기 검사: 날짜로 비교할 수 있으면 날짜로, 아니면 같은 단위끼리.
  const end = input.endTermCode ? parsePolicyTerm(input.endTermCode) : null;
  const pay = input.paymentTermCode ? parsePolicyTerm(input.paymentTermCode) : null;
  if (
    end &&
    pay &&
    end.kind !== 'whole' &&
    pay.kind !== 'lump' &&
    pay.kind !== 'full' &&
    end.kind !== 'custom' &&
    pay.kind !== 'custom'
  ) {
    const birth = input.insuredCustomerId ? (usable(input.insuredCustomerId)?.birthDate ?? null) : null;
    const terms = {
      contractDate: input.contractDate,
      endTermCode: input.endTermCode,
      paymentTermCode: input.paymentTermCode,
    };
    const endDate = isPolicyDate(input.contractDate) ? policyMaturityDate(terms, birth) : null;
    const payDate = isPolicyDate(input.contractDate) ? policyPaymentEndDate(terms, birth) : null;
    const exceeds =
      endDate && payDate
        ? payDate > endDate
        : end.kind === pay.kind && 'n' in end && 'n' in pay
          ? pay.n > end.n
          : false;
    if (exceeds) add('payment_exceeds_end', 'paymentTermCode', '납입 기간이 보험 기간(만기)보다 깁니다.');
  }

  const no = input.policyNumber?.trim() || null;
  if (no) {
    const dup = ctx.existing.some(
      (p) =>
        !p.deletedAt &&
        p.id !== ctx.editingId &&
        p.customerId === input.customerId &&
        p.insurerId === input.insurerId &&
        p.policyNumber !== null &&
        normNo(p.policyNumber) === normNo(no),
    );
    if (dup) add('duplicate', 'policyNumber', '같은 고객·보험사·증권번호가 이미 있습니다.');
  }

  if (issues.length) return { ok: false, issues };
  const { premium: _premium, ...rest } = input;
  void _premium;
  // 빈 계약일('')은 없음(null)으로 돌려준다 — 그대로 두면 DB 의 ::date 변환이 거부해 검증을 통과한 저장이 실패한다
  return {
    ok: true,
    value: {
      ...rest,
      contractDate: rest.contractDate === '' ? null : rest.contractDate,
      productName,
      policyNumber: no,
      premiumKrw,
    },
  };
}
