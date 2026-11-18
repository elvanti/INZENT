// 청구내역 PoC 화면. 상태 전이·집계·재청구·엑셀·일괄 전송 판단은 모두 packages/shared/src/claims 엔진이 한다.
import {
  CLAIM_BULK_SKIP_LABELS,
  CLAIM_LINE_LABELS,
  CLAIM_STATUS_LABELS,
  CLAIM_TABS,
  CLAIM_TAB_LABELS,
  CLAIM_TARGET_STATUS_LABELS,
  RECLAIMABLE_STATUSES,
  aggregateClaimStatus,
  canDeleteClaim,
  canEditClaim,
  canSendClaim,
  claimExportRows,
  claimRowsToCsv,
  filterClaims,
  filterVisibleClaims,
  findClaimTransition,
  nextClaimStatuses,
  parseClaimAmount,
  planBulkSend,
  prepareReclaim,
  reclaimChain,
  softDeleteClaim,
  summarizeClaims,
  transitionClaim,
  updateClaimNotes,
  type ClaimRecord,
  type ClaimStatus,
  type ClaimStatusHistory,
  type ClaimTab,
  type ClaimTargetStatus,
  type InsuranceLine,
} from '@bozone/shared';
import { demoClaims, NOW, plannerNames, viewers } from './demo-data';
import './styles.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : '');

let claims = demoClaims();
const histories = new Map<string, ClaimStatusHistory[]>();
let nextNo = Math.max(...claims.map((c) => c.claimNo)) + 1;
let clock = 0;
/** 누를 때마다 1분씩 흐르는 가짜 시계(이력 순서가 보이도록). */
const now = () => {
  clock++;
  return `${NOW.slice(0, 11)}${String(14 + Math.floor(clock / 60)).padStart(2, '0')}:${String(clock % 60).padStart(2, '0')}`;
};

const state = {
  viewer: 'planner',
  tab: 'all' as ClaimTab,
  line: '' as InsuranceLine | '',
  query: '',
  selected: new Set<string>(),
  openId: null as string | null,
  message: '',
};

const viewer = () => viewers[state.viewer]!.viewer;
const visible = () => filterVisibleClaims(viewer(), claims);
const listed = () =>
  filterClaims(visible(), { tab: state.tab, line: state.line || undefined, query: state.query || undefined });
const byId = (id: string) => claims.find((c) => c.id === id);
const replace = (c: ClaimRecord) => {
  claims = claims.map((x) => (x.id === c.id ? c : x));
};
const badge = (s: ClaimStatus) => `<span class="claim-badge claim-badge--${s}">${CLAIM_STATUS_LABELS[s]}</span>`;

function renderTotals() {
  const s = summarizeClaims(visible());
  $('totals').innerHTML = [
    ['all', '전체', `${s.tabCounts.all}건`],
    ['paid', '지급액 합계', won(s.paidTotalKrw)],
    ['paidCount', '지급 확인', `${s.paidCount}건`],
    ['unpaid', '지급액 미입력', `${s.unpaidSentCount}건`],
  ]
    .map(([id, label, v]) => `<div class="claim-total" data-total="${id}"><span>${label}</span><strong>${v}</strong></div>`)
    .join('');
  $('tabs').innerHTML = CLAIM_TABS.map(
    (t) =>
      `<button type="button" role="tab" data-tab="${t}" aria-selected="${t === state.tab}">${CLAIM_TAB_LABELS[t]} <b>${s.tabCounts[t]}</b></button>`,
  ).join('');
}

function renderList() {
  const owner = ['owner', 'admin'].includes(viewer().role);
  $('list').innerHTML =
    listed()
      .map(
        (c) => `<li class="claim-row${c.id === state.openId ? ' is-open' : ''}" data-id="${c.id}">
          <input type="checkbox" class="claim-select" aria-label="${c.claimNo}번 선택" ${state.selected.has(c.id) ? 'checked' : ''} />
          <button type="button" class="claim-open">
            <span class="claim-no">#${c.claimNo}</span>
            <strong>${esc(c.insuredName)}</strong>
            ${badge(c.status)}
            <span class="claim-insurers">${c.targets.map((t) => esc(t.insurerName)).join(' · ')}</span>
            <span class="claim-meta">${CLAIM_LINE_LABELS[c.line]} · 작성 ${day(c.createdAt)}${c.reclaimOfId ? ' · 재청구' : ''}${owner ? ` · 담당 ${esc(plannerNames[c.ownerUserId] ?? '')}` : ''}</span>
            <span class="claim-paid">${c.paidAmountKrw !== null ? won(c.paidAmountKrw) : ''}</span>
          </button>
        </li>`,
      )
      .join('') || '<li class="claim-empty">청구가 없습니다.</li>';
}

const NOTE_ERRORS: Record<string, string> = {
  memo_too_long: '메모는 4,000자까지입니다.',
  invalid_amount: '지급액을 읽을 수 없습니다.',
  invalid_date: '지급일이 올바르지 않습니다.',
  paid_before_sent: '지급액은 청구 완료 뒤에 적습니다.',
  deleted: '삭제된 청구입니다.',
};

function renderDetail() {
  const sec = $('detail');
  const c = state.openId ? byId(state.openId) : undefined;
  if (!c || c.deletedAt !== null || !visible().includes(c)) {
    sec.hidden = true;
    return;
  }
  sec.hidden = false;
  const v = viewer();
  const edit = canEditClaim(v, c);
  const send = canSendClaim(v, c);
  const actions = nextClaimStatuses(c.status)
    .filter((to) => (to === 'sending' ? send : edit))
    .map((to) => `<button type="button" class="claim-btn" data-to="${to}">${findClaimTransition(c.status, to)!.action}</button>`);
  if (c.status === 'signed' && send) {
    actions.unshift('<button type="button" class="claim-btn claim-btn--primary" data-to="document_ready" data-crypto="1">문서 생성(브라우저)</button>');
  }
  const targets = c.targets
    .map((t) => {
      const sim =
        c.status === 'sending' && send && (t.status === 'sending' || t.status === 'queued')
          ? `<button type="button" class="claim-btn claim-btn--small" data-target="${t.seq}" data-result="delivered">전달됨</button>
             <button type="button" class="claim-btn claim-btn--small" data-target="${t.seq}" data-result="failed">실패</button>`
          : '';
      return `<li data-seq="${t.seq}"><span>${t.seq}. ${esc(t.insurerName)}</span> <span class="claim-tstatus claim-tstatus--${t.status}">${CLAIM_TARGET_STATUS_LABELS[t.status]}</span> ${sim}</li>`;
    })
    .join('');
  const chain = reclaimChain(claims, c.id);
  const hist = histories.get(c.id) ?? [];
  sec.innerHTML = `
    <h2>#${c.claimNo} ${esc(c.insuredName)} ${badge(c.status)}</h2>
    <p class="claim-meta">${CLAIM_LINE_LABELS[c.line]} · ${c.signMode === 'untact' ? '비대면 서명' : '대면 서명'} · 작성 ${day(c.createdAt)}${c.submittedAt ? ` · 전송 ${day(c.submittedAt)}` : ''}${c.completedAt ? ` · 완료 ${day(c.completedAt)}` : ''}</p>
    ${chain.length > 1 ? `<p id="chain" class="claim-chain">재청구: ${chain.map((x) => (x.id === c.id ? `<b>#${x.claimNo}</b>` : `#${x.claimNo}`)).join(' → ')}</p>` : ''}
    <h3>보험사</h3><ul id="targets" class="claim-targets">${targets}</ul>
    <div id="actions" class="claim-actions">${actions.join('')}</div>
    <h3>메모·지급액</h3>
    <form id="noteForm" class="claim-note" novalidate>
      <label>메모 <textarea name="memo" rows="2" ${edit ? '' : 'disabled'}>${esc(c.memo)}</textarea></label>
      <div class="claim-note-row">
        <label>지급액 <input name="paid" inputmode="numeric" value="${c.paidAmountKrw ?? ''}" placeholder="예: 125만" ${edit ? '' : 'disabled'} /></label>
        <label>지급일 <input name="paidAt" type="date" value="${c.paidAt ?? ''}" ${edit ? '' : 'disabled'} /></label>
      </div>
      ${edit ? '<button type="submit" class="claim-btn" id="saveNote">저장</button>' : ''}
      <p id="noteErrors" class="claim-error"></p>
    </form>
    <div class="claim-actions">
      ${edit && RECLAIMABLE_STATUSES.includes(c.status) ? '<button type="button" id="reclaimBtn" class="claim-btn">재청구</button>' : ''}
      ${canDeleteClaim(v, c) ? '<button type="button" id="deleteBtn" class="claim-btn claim-btn--danger">삭제</button>' : ''}
    </div>
    <p id="message" class="claim-error">${esc(state.message)}</p>
    <h3>상태 이력</h3>
    <ol id="history" class="claim-history">${
      hist.map((h) => `<li>${h.at.slice(11)} ${CLAIM_STATUS_LABELS[h.fromStatus!]} → ${CLAIM_STATUS_LABELS[h.toStatus]} · ${esc(h.reason)}${h.actorKind === 'crypto' ? ' (문서 생성 경로)' : ''}</li>`).join('') ||
      '<li class="claim-empty">이 화면에서 바꾼 이력이 여기에 쌓입니다.</li>'
    }</ol>`;
}

function render() {
  renderTotals();
  renderList();
  renderDetail();
  ($('selectAll') as HTMLInputElement).checked = listed().length > 0 && listed().every((c) => state.selected.has(c.id));
}

/** 상태 전이 + 대상 상태 맞추기(가상 전송). */
function move(c: ClaimRecord, to: ClaimStatus, crypto = false) {
  const r = transitionClaim(c, to, { actorUserId: viewer().userId, actorKind: crypto ? 'crypto' : 'planner', at: now() });
  if (!r.ok) {
    state.message = `바꿀 수 없습니다(${r.error}).`;
    return;
  }
  const retarget = (map: Partial<Record<ClaimTargetStatus, ClaimTargetStatus>>) =>
    r.claim.targets.map((t) => ({ ...t, status: map[t.status] ?? t.status }));
  let next = r.claim;
  if (to === 'document_ready') next = { ...next, targets: retarget({ pending: 'document_ready' }) };
  if (to === 'sending') next = { ...next, targets: retarget({ document_ready: 'sending', failed: 'sending' }) };
  if (to === 'draft') next = { ...next, targets: retarget({ document_ready: 'pending' }) };
  if (to === 'canceled') next = { ...next, targets: retarget({ pending: 'canceled', document_ready: 'canceled', queued: 'canceled' }) };
  replace(next);
  histories.set(c.id, [...(histories.get(c.id) ?? []), r.history]);
  state.message = '';
}

// ---- 이벤트 ----
const viewerSel = $<HTMLSelectElement>('viewer');
viewerSel.innerHTML = Object.entries(viewers)
  .map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`)
  .join('');
viewerSel.addEventListener('change', () => {
  state.viewer = viewerSel.value;
  state.selected.clear();
  state.openId = null;
  $('bulkResult').hidden = true;
  render();
});
$<HTMLSelectElement>('line').addEventListener('change', (e) => {
  state.line = (e.target as HTMLSelectElement).value as InsuranceLine | '';
  render();
});
$<HTMLInputElement>('query').addEventListener('input', (e) => {
  state.query = (e.target as HTMLInputElement).value;
  render();
});
$('tabs').addEventListener('click', (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>('[data-tab]')?.dataset.tab as ClaimTab | undefined;
  if (!t) return;
  state.tab = t;
  render();
});
$('list').addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  const id = el.closest<HTMLElement>('[data-id]')?.dataset.id;
  if (!id) return;
  if (el.classList.contains('claim-select')) {
    if ((el as HTMLInputElement).checked) state.selected.add(id);
    else state.selected.delete(id);
  } else {
    state.openId = id;
    state.message = '';
  }
  render();
});
$<HTMLInputElement>('selectAll').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  for (const c of listed()) {
    if (on) state.selected.add(c.id);
    else state.selected.delete(c.id);
  }
  render();
});

$('detail').addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLButtonElement>('button');
  const c = state.openId ? byId(state.openId) : undefined;
  if (!el || !c || el.type === 'submit') return; // 저장은 submit 이벤트가 처리한다(여기서 다시 그리면 폼이 사라진다)
  if (el.dataset.to) move(c, el.dataset.to as ClaimStatus, el.dataset.crypto === '1');
  else if (el.dataset.target) {
    const seq = Number(el.dataset.target);
    const targets = c.targets.map((t) => (t.seq === seq ? { ...t, status: el.dataset.result as ClaimTargetStatus } : t));
    replace({ ...c, targets });
    const agg = aggregateClaimStatus(targets);
    if (agg !== 'sending') move(byId(c.id)!, agg);
  } else if (el.id === 'reclaimBtn') {
    const r = prepareReclaim(c, { newId: `c${nextNo}`, claimNo: nextNo, actorUserId: viewer().userId, at: now() });
    if (r.ok) {
      nextNo++;
      claims = [...claims, r.claim];
      state.openId = r.claim.id;
      state.tab = 'all';
    }
  } else if (el.id === 'deleteBtn') {
    const r = softDeleteClaim(c, now());
    if (r.ok) {
      replace(r.claim);
      state.openId = null;
      state.selected.delete(c.id);
    } else state.message = r.error === 'sending' ? '전송 중인 청구는 삭제할 수 없습니다.' : '이미 삭제했습니다.';
  }
  render();
});

$('detail').addEventListener('submit', (e) => {
  e.preventDefault();
  const c = state.openId ? byId(state.openId) : undefined;
  if (!c) return;
  const f = new FormData(e.target as HTMLFormElement);
  const paidRaw = String(f.get('paid') ?? '').trim();
  const paidAtRaw = String(f.get('paidAt') ?? '');
  const amount = paidRaw === '' ? null : parseClaimAmount(paidRaw);
  const r = updateClaimNotes(
    c,
    { memo: String(f.get('memo') ?? ''), paidAmountKrw: amount === null && paidRaw !== '' ? -1 : amount, paidAt: paidAtRaw || null },
    now(),
  );
  if (r.ok) {
    replace(r.claim);
    render();
  } else {
    $('noteErrors').innerHTML = r.errors.map((x) => `<span data-error="${x}">${NOTE_ERRORS[x]}</span>`).join(' ');
  }
});

$('bulkBtn').addEventListener('click', () => {
  const chosen = visible().filter((c) => state.selected.has(c.id));
  const plan = planBulkSend(viewer(), filterClaims(chosen));
  const sec = $('bulkResult');
  sec.hidden = false;
  sec.innerHTML = `<strong id="bulkSummary">새로 보냄 ${plan.send.length}건 · 재시도 ${plan.retry.length}건 · 보험사 ${plan.targetCount}곳</strong>
    <ul>${plan.skipped.map((s) => `<li data-reason="${s.reason}">#${s.claim.claimNo} ${esc(s.claim.insuredName)} — ${CLAIM_BULK_SKIP_LABELS[s.reason]}</li>`).join('')}</ul>`;
});

$('exportBtn').addEventListener('click', () => {
  const masked = !$<HTMLInputElement>('unmask').checked;
  const csv = claimRowsToCsv(claimExportRows(listed(), { masked }));
  const pre = $('csvPreview');
  pre.hidden = false;
  pre.textContent = csv.replace(/^﻿/, '').split('\r\n').slice(0, 4).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `청구내역_${NOW.slice(0, 10)}${masked ? '' : '_마스킹해제'}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
});

render();
