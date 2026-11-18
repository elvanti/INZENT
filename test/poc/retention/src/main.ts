// 보관·파기 PoC. 판정은 모두 packages/shared/src/retention 엔진이 한다.
import {
  cancelTenantClosure,
  completeTenantPurge,
  planRetentionPurge,
  requestTenantClosure,
  tenantClosureStatus,
  type RetentionClaim,
  type RetentionFile,
  type RetentionTenant,
} from '@bozone/shared';
import './base.css';
import './styles.css';

let clock = Date.parse('2026-11-18T10:00:00+09:00');
const nowIso = () => new Date(clock).toISOString();
const CLAIMS: (RetentionClaim & { label: string })[] = [
  {
    id: 'c1',
    label: '2023-11-10 실손 청구(완료)',
    status: 'sent',
    retentionUntil: '2026-11-10',
    deletedAt: null,
    purgedAt: null,
  },
  {
    id: 'c2',
    label: '2023-11-18 골절 청구(완료)',
    status: 'sent',
    retentionUntil: '2026-11-18',
    deletedAt: null,
    purgedAt: null,
  },
  {
    id: 'c3',
    label: '2023-10-01 진단금(전송 중)',
    status: 'sending',
    retentionUntil: '2026-10-01',
    deletedAt: null,
    purgedAt: null,
  },
  {
    id: 'c4',
    label: '2024-03-02 입원 청구(완료)',
    status: 'sent',
    retentionUntil: '2027-03-02',
    deletedAt: null,
    purgedAt: null,
  },
  {
    id: 'c5',
    label: '2023-09-09 삭제한 초안',
    status: 'draft',
    retentionUntil: '2026-09-09',
    deletedAt: '2023-09-10T00:00',
    purgedAt: null,
  },
];
const FILES: (RetentionFile & { label: string })[] = [
  { id: 'f1', label: 'c1 진단서 PDF', claimId: 'c1', retentionUntil: '2026-11-10', purgedAt: null },
  { id: 'f2', label: 'c3 영수증', claimId: 'c3', retentionUntil: '2026-10-01', purgedAt: null },
  { id: 'f3', label: '반출 파일(독립)', claimId: null, retentionUntil: '2026-11-01', purgedAt: null },
];
let tenant: RetentionTenant = { status: 'active', closingRequestedAt: null, purgeAfter: null };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (ms: number) =>
  new Date(ms).toLocaleString('ko-KR', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const HOLD: Record<string, string> = {
  in_progress: '보류(진행 중)',
  bad_date: '보류(날짜 오류)',
  claim_retained: '보류(청구 보관 중)',
};

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>보관·파기</h1>
    <p class="p-warn">가상 데이터. 청구 보관 3년·해지 유예 30일은 제안값입니다(법률 검토). 보관 만료일 당일까지는 보관하고 다음 날부터 파기 후보입니다.</p>
    <div class="p-form">지금 <strong id="now"></strong>
      <button id="plus1d" class="p-btn sm" type="button">+1일</button>
      <button id="plus30d" class="p-btn sm" type="button">+30일</button></div>
  </div></header>
  <main class="p-wrap p-main">
    <section class="p-card"><h2>청구</h2><div class="p-scroll"><table id="claims" class="p-table"></table></div></section>
    <section class="p-card"><h2>파일</h2><div class="p-scroll"><table id="files" class="p-table"></table></div></section>
    <section class="p-card"><h2>조직 해지</h2>
      <div class="p-form">
        <button id="closeBtn" class="p-btn" type="button">해지 요청</button>
        <button id="cancelBtn" class="p-btn sm" type="button">해지 취소</button>
        <button id="purgeBtn" class="p-btn sm" type="button">파기 잡 완료</button>
      </div>
      <div id="tenant" class="p-result"></div>
      <div id="tenantMsg" class="p-muted"></div>
    </section>
  </main>`;

function render() {
  $('now').textContent = fmt(clock);
  const plan = planRetentionPurge({ claims: CLAIMS, files: FILES, now: nowIso() });
  const state = (purge: string[], held: { id: string; reason: string }[], id: string) =>
    purge.includes(id)
      ? '<span class="p-badge bad">파기 후보</span>'
      : held.find((h) => h.id === id)
        ? `<span class="p-badge warn">${HOLD[held.find((h) => h.id === id)!.reason]}</span>`
        : '<span class="p-badge ok">보관</span>';
  $('claims').innerHTML =
    `<thead><tr><th>청구</th><th>보관 만료일</th><th>판정</th></tr></thead><tbody>${CLAIMS.map((c) => `<tr data-id="${c.id}"><td>${c.label}</td><td>${c.retentionUntil}</td><td>${state(plan.claims.purge, plan.claims.held, c.id)}</td></tr>`).join('')}</tbody>`;
  $('files').innerHTML =
    `<thead><tr><th>파일</th><th>보관 만료일</th><th>판정</th></tr></thead><tbody>${FILES.map((f) => `<tr data-id="${f.id}"><td>${f.label}</td><td>${f.retentionUntil}</td><td>${state(plan.files.purge, plan.files.held, f.id)}</td></tr>`).join('')}</tbody>`;
  const s = tenantClosureStatus(tenant, nowIso());
  const phase = { active: '사용 중', grace: '해지 유예', purge_due: '파기 예정', closed: '해지됨' }[s.phase];
  $('tenant').innerHTML =
    `<span class="p-badge ${s.phase === 'active' ? 'ok' : s.phase === 'grace' ? 'warn' : 'bad'}">${phase}</span> ${s.daysLeft !== null && s.phase === 'grace' ? `남은 ${s.daysLeft}일 · ` : ''}${s.exportAllowed ? '반출 가능' : '반출 불가'}`;
}

const MSG: Record<string, string> = {
  bad_state: '지금 상태에서는 할 수 없습니다.',
  grace_over: '유예 기간이 지나 취소할 수 없습니다.',
  not_due: '유예 기간이 아직 남았습니다.',
};
document.addEventListener('click', (e) => {
  const id = (e.target as HTMLElement).id;
  let r: ReturnType<typeof cancelTenantClosure> | null = null;
  if (id === 'plus1d') clock += 86_400_000;
  else if (id === 'plus30d') clock += 30 * 86_400_000;
  else if (id === 'closeBtn') r = requestTenantClosure(tenant, nowIso());
  else if (id === 'cancelBtn') r = cancelTenantClosure(tenant, nowIso());
  else if (id === 'purgeBtn') r = completeTenantPurge(tenant, nowIso());
  else return;
  if (r) {
    if (r.ok) tenant = r.tenant;
    $('tenantMsg').textContent = r.ok ? '' : MSG[r.reason]!;
  }
  render();
});
render();
