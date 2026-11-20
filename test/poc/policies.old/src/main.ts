// 보험내역 PoC. 판정은 모두 packages/shared/src/policies 엔진이 한다.
import {
  CUSTOMER_POLICY_STATUS_LABELS,
  POLICY_END_TERM_CODES,
  POLICY_PAYMENT_TERM_CODES,
  policyTermLabel,
  summarizeCustomerPolicies,
  validatePolicyInput,
  type PolicyInput,
  type PolicyRow,
} from '@bozone/shared';
import './base.css';
import './styles.css';

const NOW = '2026-11-18T10:00';
const CUSTOMER = { id: 'c1', tenantId: 'T1', deletedAt: null, birthDate: '1985-07-01' };
const INSURERS = [
  { id: 1, name: '가나손해보험', active: true },
  { id: 2, name: '다라생명', active: true },
  { id: 3, name: '(폐업) 마바생명', active: false },
];
type Stored = PolicyRow & { insurerId: number | null; policyNumber: string | null };
let rows: Stored[] = [
  { id: 'p1', customerId: 'c1', productName: '건강보험', premiumKrw: 55000, contractDate: '2020-03-15', endTermCode: 'a80', paymentTermCode: 'y20', insuredBirthDate: CUSTOMER.birthDate, deletedAt: null, insurerId: 1, policyNumber: 'K-1001' },
  { id: 'p2', customerId: 'c1', productName: '암보험', premiumKrw: 30000, contractDate: '2016-05-01', endTermCode: 'whole', paymentTermCode: 'y20', insuredBirthDate: CUSTOMER.birthDate, deletedAt: null, insurerId: 2, policyNumber: 'D-77' },
  { id: 'p3', customerId: 'c1', productName: '운전자보험', premiumKrw: 12000, contractDate: '2006-12-10', endTermCode: 'y20', paymentTermCode: 'y10', insuredBirthDate: CUSTOMER.birthDate, deletedAt: null, insurerId: 1, policyNumber: null },
  { id: 'p4', customerId: 'c1', productName: '저축보험(일시납)', premiumKrw: 10000000, contractDate: '2019-01-02', endTermCode: 'y10', paymentTermCode: 'lump', insuredBirthDate: CUSTOMER.birthDate, deletedAt: null, insurerId: 2, policyNumber: null },
];
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const opts = (codes: readonly string[], sel: string) => codes.map((c) => `<option value="${c}" ${c === sel ? 'selected' : ''}>${policyTermLabel(c)}</option>`).join('');

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>보험내역</h1>
    <p class="p-warn">가상 고객 김민준(1985-07-01). 오늘은 2026-11-18로 고정. 보험료는 월 보험료로 봅니다.</p>
  </div></header>
  <main class="p-wrap p-main">
    <section class="p-card"><h2>고객 보험내역</h2>
      <div id="total" class="p-result"></div>
      <div class="p-scroll"><table id="summary" class="p-table"></table></div>
    </section>
    <section class="p-card"><h2>증권 등록</h2>
      <div class="p-form">
        <label>상품명 <input id="product" value="실손의료보험" /></label>
        <label>보험사 <select id="insurer">${INSURERS.map((i) => `<option value="${i.id}">${i.name}</option>`).join('')}</select></label>
        <label>증권번호 <input id="policyNo" value="" /></label>
      </div>
      <div class="p-form">
        <label>월 보험료 <input id="premium" value="55,000" /></label>
        <label>계약일 <input id="contract" value="2024-02-29" /></label>
        <label>만기 <select id="endTerm">${opts(POLICY_END_TERM_CODES, 'y20')}</select></label>
        <label>납입 <select id="payTerm">${opts(POLICY_PAYMENT_TERM_CODES, 'y20')}</select></label>
        <button id="saveBtn" class="p-btn" type="button">등록</button>
      </div>
      <ul id="errors" class="po-errors"></ul>
    </section>
  </main>`;

function render() {
  const s = summarizeCustomerPolicies(rows, NOW);
  $('total').textContent = `납입 중 월 보험료 합계 ${won(s.monthlyPremiumKrw)}${s.unknownCount ? ` · 기간을 알 수 없는 증권 ${s.unknownCount}건` : ''}`;
  $('summary').innerHTML = `<thead><tr><th>상품</th><th>상태</th><th>만기</th><th>납입 종료</th><th>보험료</th></tr></thead><tbody>${s.items
    .map(
      (i) => `<tr><td>${i.productName}</td><td><span class="p-badge ${i.status === 'paying' ? 'ok' : i.status === 'unknown' ? 'off' : 'warn'}">${CUSTOMER_POLICY_STATUS_LABELS[i.status]}</span>${i.maturingSoon ? ' <span class="p-badge bad">30일 안 만기</span>' : ''}</td>
      <td>${i.maturityDate ?? '종신·미정'}</td><td>${i.paymentEndDate ?? '-'}</td><td>${i.premiumKrw === null ? '-' : won(i.premiumKrw)}</td></tr>`,
    )
    .join('')}</tbody>`;
}

$('saveBtn').addEventListener('click', () => {
  const input: PolicyInput = {
    customerId: 'c1',
    insurerId: Number($<HTMLSelectElement>('insurer').value),
    line: 'non_life',
    productName: $<HTMLInputElement>('product').value,
    policyNumber: $<HTMLInputElement>('policyNo').value || null,
    contractorCustomerId: 'c1',
    contractorName: null,
    insuredCustomerId: 'c1',
    insuredName: null,
    premium: $<HTMLInputElement>('premium').value,
    contractDate: $<HTMLInputElement>('contract').value || null,
    endTermCode: $<HTMLSelectElement>('endTerm').value,
    endTermText: null,
    paymentTermCode: $<HTMLSelectElement>('payTerm').value,
    paymentTermText: null,
  };
  const r = validatePolicyInput(input, {
    tenantId: 'T1',
    now: NOW,
    insurers: INSURERS,
    customers: [CUSTOMER],
    existing: rows.map((x) => ({ id: x.id, customerId: x.customerId, insurerId: x.insurerId, policyNumber: x.policyNumber, deletedAt: x.deletedAt })),
  });
  if (!r.ok) {
    $('errors').innerHTML = r.issues.map((i) => `<li>${i.message}</li>`).join('');
    return;
  }
  $('errors').innerHTML = '';
  rows = [
    ...rows,
    {
      id: `p${rows.length + 1}`,
      customerId: 'c1',
      productName: r.value.productName,
      premiumKrw: r.value.premiumKrw,
      contractDate: r.value.contractDate,
      endTermCode: r.value.endTermCode,
      paymentTermCode: r.value.paymentTermCode,
      insuredBirthDate: CUSTOMER.birthDate,
      deletedAt: null,
      insurerId: r.value.insurerId,
      policyNumber: r.value.policyNumber,
    },
  ];
  render();
});
render();
