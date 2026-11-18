// 고객 자동 채움 PoC. 판정은 packages/shared/src/claim-prefill 엔진과 템플릿 엔진이 한다.
import {
  deriveClaimPrefillContext,
  mergeClaimPartyPrefill,
  parseTemplate,
  planClaimPartyPrefill,
  resolveParties,
  type ClaimPartyDraft,
  type PrefillCustomer,
  type PrefillRelation,
} from '@bozone/shared';
import raw from '../../../../data/claim-templates/non_life/v1.json';
import './base.css';
import './styles.css';

const parsed = parseTemplate(raw);
if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
const template = parsed.template;
const NOW = '2026-11-18T10:00';

const c = (
  id: string,
  name: string,
  birthDate: string,
  phone: string,
  over: Partial<PrefillCustomer> = {},
): PrefillCustomer => ({
  id,
  tenantId: 'T1',
  deletedAt: null,
  name,
  phone,
  birthDate,
  rrnFront6: birthDate.slice(2).replaceAll('-', ''),
  rrnBack1: '1',
  hasRrnEnc: true,
  jobCode: null,
  jobText: null,
  workplaceName: null,
  homeAddress: '서울시 중구 세종대로 1',
  homeAddressDetail: '101호',
  ...over,
});
const CUSTOMERS: PrefillCustomer[] = [
  c('kid', '김하늘', '2015-05-05', '010-5555-6666', { rrnBack1: '4' }),
  c('dad', '김민준', '1985-03-07', '010-1234-5678', { jobText: '회사원', workplaceName: '보존상사' }),
  c('mom', '이서연', '1987-08-21', '010-2222-3333', { hasRrnEnc: false }),
  c('adult', '박도윤', '1990-01-15', '010-7777-8888'),
  c('orphan', '최하은', '2016-09-09', '010-4444-0000'),
  c('aunt', '최지수', '1980-02-02', '010-3333-1111'),
];
const RELATIONS: PrefillRelation[] = [
  { customerId: 'kid', relatedCustomerId: 'dad', relationCode: '부' },
  { customerId: 'kid', relatedCustomerId: 'mom', relationCode: '모' },
  { customerId: 'orphan', relatedCustomerId: 'aunt', relationCode: '부모' },
];
const ROLE_LABEL = Object.fromEntries(template.parties.map((p) => [p.role, p.label]));

let drafts: ClaimPartyDraft[] = [];
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>고객 자동 채움</h1>
    <p class="p-warn">가상 고객입니다. 손해보험 템플릿 v${template.version}. 주민번호 13자리는 화면·엔진이 보지 않고 "어느 고객에서 복사할지"만 정합니다.</p>
  </div></header>
  <main class="p-wrap p-main">
    <section class="p-card"><h2>청구 시작</h2>
      <div class="p-form">
        <label>피보험자 <select id="insured">${CUSTOMERS.filter((x) => ['kid', 'adult', 'orphan'].includes(x.id))
          .map((x) => `<option value="${x.id}">${x.name} (${x.birthDate})</option>`)
          .join('')}</select></label>
        <label>사고일 <input id="accident" type="date" value="2026-11-10" /></label>
        <button id="prefillBtn" class="p-btn" type="button">고객 정보로 채우기</button>
      </div>
      <div id="context" class="p-result"></div>
      <div class="p-form">
        <label>피보험자 전화 직접 수정 <input id="editPhone" value="" placeholder="010-0000-0000" /></label>
        <button id="applyEdit" class="p-btn sm" type="button">적용</button>
      </div>
    </section>
    <section class="p-card"><h2>당사자</h2>
      <div class="p-scroll"><table id="parties" class="p-table"></table></div>
      <div id="conflicts" class="cp-conflicts"></div>
      <ul id="notices" class="cp-notices"></ul>
    </section>
  </main>`;

function render(conflicts: string[] = [], notices: string[] = []) {
  const ROWS = drafts
    .map(
      (d) => `<tr data-role="${d.role}"><td>${ROLE_LABEL[d.role] ?? d.role}</td>
      <td>${d.sameAsRole ? `${ROLE_LABEL[d.sameAsRole]}와 동일` : (d.name ?? '-')}</td>
      <td>${d.phone ?? '-'}</td><td>${d.rrnFront6 ? `${d.rrnFront6}-${d.rrnBack1}******` : '-'}</td>
      <td>${d.sameAsRole ? '-' : d.rrnEncFromCustomerId ? '고객 암호문 복사' : '복사 안 함(직접 입력)'}</td>
      <td>${d.relationCode ?? '-'}</td><td>${d.address ?? '-'}</td></tr>`,
    )
    .join('');
  $('parties').innerHTML =
    `<thead><tr><th>역할</th><th>이름</th><th>전화</th><th>주민번호</th><th>13자리</th><th>관계</th><th>주소</th></tr></thead><tbody>${ROWS}</tbody>`;
  $('conflicts').innerHTML = conflicts.length
    ? `<span class="p-badge warn">고객 정보와 다름(유지함)</span> ${conflicts.join(' · ')}`
    : '';
  $('notices').innerHTML = notices.map((n) => `<li>${n}</li>`).join('');
}

const FIELD_LABEL: Record<string, string> = {
  phone: '전화',
  address: '주소',
  name: '이름',
  workplace: '직장',
  customerId: '고객',
};

function prefill() {
  const insured = CUSTOMERS.find((x) => x.id === $<HTMLSelectElement>('insured').value)!;
  const ctx = deriveClaimPrefillContext({
    insuredBirthDate: insured.birthDate,
    accidentDate: $<HTMLInputElement>('accident').value || null,
    now: NOW,
  });
  $('context').innerHTML =
    ctx.insured_is_minor === undefined
      ? '<span class="p-badge off">나이 판정 불가</span>'
      : ctx.insured_is_minor
        ? '<span class="p-badge warn">미성년</span> 친권자 서명이 필요합니다.'
        : '<span class="p-badge ok">성인</span>';
  const parties = resolveParties(template, { guardian_mode: 'joint' }, ctx);
  const r = planClaimPartyPrefill({ tenantId: 'T1', parties, insured, customers: CUSTOMERS, relations: RELATIONS });
  if (!r.ok) {
    render([], ['피보험자를 쓸 수 없습니다.']);
    return;
  }
  const sameInsured = drafts.find((d) => d.role === 'insured')?.customerId === insured.id;
  const merged = mergeClaimPartyPrefill(sameInsured ? drafts : [], r.drafts);
  const roles = new Set(r.drafts.map((d) => d.role));
  drafts = merged.drafts.filter((d) => roles.has(d.role));
  render(
    merged.conflicts.map(
      (x) => `${ROLE_LABEL[x.role]} ${FIELD_LABEL[x.field] ?? x.field}: 입력값 ${x.existing}, 고객 ${x.fromCustomer}`,
    ),
    r.notices.map((n) => `${ROLE_LABEL[n.role]}: ${n.message}`),
  );
}

$('prefillBtn').addEventListener('click', prefill);
$('applyEdit').addEventListener('click', () => {
  const v = $<HTMLInputElement>('editPhone').value.replace(/\D/g, '');
  drafts = drafts.map((d) => (d.role === 'insured' ? { ...d, phone: v || null } : d));
  render();
});
render();
