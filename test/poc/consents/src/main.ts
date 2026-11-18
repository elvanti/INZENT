// 동의·위임 PoC 화면. 판정은 모두 packages/shared/src/consents 엔진이 한다.
import {
  CONSENT_METHODS,
  CONSENT_METHOD_LABELS,
  CONSENT_STATE_LABELS,
  CONSENT_TYPES,
  CONSENT_TYPE_LABELS,
  CUSTOMER_CONSENT_TYPES,
  checkClaimConsents,
  listExpiringConsents,
  resolveConsentStatus,
  validateConsentRecord,
  type ConsentMethod,
  type ConsentRecord,
  type ConsentType,
} from '@bozone/shared';
import { NOW, customers, documents, initialRecords } from './demo-data';
import './styles.css';

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const nameOf = (id: string) => customers.find((c) => c.id === id)?.name ?? id;
const fmt = (iso?: string | null) => (iso ? iso.replace('T', ' ') : '-');

let records: ConsentRecord[] = [...initialRecords];
let selected = 'c1';
let strict = false;
let within = 30;
let seq = 1000;

const app = document.getElementById('app')!;
app.innerHTML = `
  <header class="cons-header"><div class="cons-wrap">
    <h1>동의·위임</h1>
    <p class="cons-warn">가상 데이터입니다. 지금은 2026년 11월 17일 낮 12시로 고정했습니다. 바꾼 내용은 새로고침하면 사라집니다.</p>
    <label class="cons-check"><input id="strict" type="checkbox" /> 새 버전 동의서 필수(구버전 무효)</label>
  </div></header>
  <main class="cons-wrap cons-layout">
    <section class="cons-card"><h2>고객</h2><ul id="list" class="cons-list"></ul></section>
    <section class="cons-card" id="detail"></section>
    <section class="cons-card"><h2>청구 가능 점검</h2>
      <p class="cons-muted">청구 당사자를 고르면 고객용 동의 5종이 모두 유효한지 봅니다.</p>
      <div id="subjects" class="cons-subjects"></div>
      <button id="checkBtn" type="button" class="cons-btn">점검</button>
      <div id="checkResult" class="cons-result"></div>
    </section>
    <section class="cons-card"><h2>만료 임박</h2>
      <label>기준 <input id="within" type="number" min="1" max="365" value="30" /> 일 이내</label>
      <ul id="expiring" class="cons-list"></ul>
    </section>
  </main>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function renderList() {
  $('list').innerHTML = customers
    .map((c) => {
      const ready = checkClaimConsents({ subjectIds: [c.id], records, documents, now: NOW, options: { requireCurrentVersion: strict } }).ready;
      return `<li><button type="button" class="cons-row${c.id === selected ? ' is-on' : ''}" data-id="${c.id}">
        <span>${esc(c.name)}</span><span class="cons-badge ${ready ? 'ok' : 'bad'}">${ready ? '청구 가능' : '동의 부족'}</span></button></li>`;
    })
    .join('');
  $('subjects').innerHTML = customers
    .map((c) => `<label class="cons-check"><input type="checkbox" class="cons-subject" value="${c.id}" /> ${esc(c.name)}</label>`)
    .join('');
}

function renderDetail() {
  const rows = CONSENT_TYPES.map((type) => {
    const s = resolveConsentStatus(selected, type, records, documents, NOW, { requireCurrentVersion: strict });
    const doc = s.document;
    const forClaim = (CUSTOMER_CONSENT_TYPES as readonly string[]).includes(type);
    return `<tr data-type="${type}">
      <td>${esc(CONSENT_TYPE_LABELS[type])}${forClaim ? '' : ' <small class="cons-muted">(설계사용)</small>'}</td>
      <td><span class="cons-state st-${s.state}">${CONSENT_STATE_LABELS[s.state]}</span>${s.outdated && s.record ? ' <span class="cons-badge warn">구버전</span>' : ''}</td>
      <td>${doc ? esc(doc.version) : '-'}${s.record ? ` · ${CONSENT_METHOD_LABELS[s.record.method]}` : ''}</td>
      <td>${fmt(s.record?.grantedAt)}${s.record?.expiresAt ? ` ~ ${fmt(s.record.expiresAt)}` : ''}</td>
      <td>${s.state === 'valid' ? '<button type="button" class="cons-btn sm cons-revoke">철회</button>' : ''}${s.issues.map((i) => `<div class="cons-err">${esc(i.message)}</div>`).join('')}</td>
    </tr>`;
  }).join('');
  $('detail').innerHTML = `<h2>${esc(nameOf(selected))}의 동의</h2>
    <div class="cons-scroll"><table class="cons-table"><thead><tr><th>종류</th><th>상태</th><th>버전·방법</th><th>기간</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
    <h3>동의 받기</h3>
    <div class="cons-form">
      <select id="addType">${CONSENT_TYPES.map((t) => `<option value="${t}">${CONSENT_TYPE_LABELS[t]}</option>`).join('')}</select>
      <select id="addMethod">${CONSENT_METHODS.map((m) => `<option value="${m}">${CONSENT_METHOD_LABELS[m]}</option>`).join('')}</select>
      <label class="cons-check"><input id="noEvidence" type="checkbox" /> 증빙 없이(오류 확인용)</label>
      <button id="addBtn" type="button" class="cons-btn">기록</button>
    </div>
    <div id="addErrors"></div>`;
}

function renderExpiring() {
  const list = listExpiringConsents({ records, documents, now: NOW, withinDays: within });
  $('expiring').innerHTML = list.length
    ? list
        .map((e) => `<li class="cons-exp">${esc(nameOf(e.customerId))} · ${esc(CONSENT_TYPE_LABELS[e.consentType])} · ${fmt(e.expiresAt)} (${e.daysLeft}일 남음)</li>`)
        .join('')
    : '<li class="cons-muted">없음</li>';
}

function renderAll() {
  const checked = [...document.querySelectorAll<HTMLInputElement>('.cons-subject:checked')].map((i) => i.value);
  renderList();
  for (const id of checked) document.querySelector<HTMLInputElement>(`.cons-subject[value="${id}"]`)!.checked = true;
  renderDetail();
  renderExpiring();
}

function runCheck() {
  const ids = [...document.querySelectorAll<HTMLInputElement>('.cons-subject:checked')].map((i) => i.value);
  const r = checkClaimConsents({ subjectIds: ids, records, documents, now: NOW, options: { requireCurrentVersion: strict } });
  const head = r.ready ? '<strong class="ok">청구 가능</strong>' : '<strong class="bad">동의 부족 — 청구 불가</strong>';
  const subs = r.subjects
    .map((s) => `<li>${esc(nameOf(s.customerId))}: ${s.ready ? '모두 유효' : `빠짐 — ${s.missing.map((t) => CONSENT_TYPE_LABELS[t]).join(', ')}`}</li>`)
    .join('');
  const issues = r.issues.map((i) => `<li class="cons-err">${esc(i.message)}</li>`).join('');
  $('checkResult').innerHTML = `${head}<ul>${subs}${issues}</ul>`;
}

document.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  const row = el.closest<HTMLElement>('.cons-row');
  if (row) {
    selected = row.dataset.id!;
    renderAll();
    return;
  }
  if (el.classList.contains('cons-revoke')) {
    const type = el.closest('tr')!.dataset.type as ConsentType;
    const s = resolveConsentStatus(selected, type, records, documents, NOW);
    if (s.record) records = records.map((r) => (r.id === s.record!.id ? { ...r, revokedAt: NOW } : r));
    renderAll();
    return;
  }
  if (el.id === 'addBtn') {
    const type = $<HTMLSelectElement>('addType').value as ConsentType;
    const method = $<HTMLSelectElement>('addMethod').value as ConsentMethod;
    const noEv = $<HTMLInputElement>('noEvidence').checked;
    const doc = documents.filter((d) => d.consentType === type).at(-1)!;
    seq += 1;
    const rec: ConsentRecord = {
      id: `rec-${seq}`,
      customerId: selected,
      consentDocumentId: doc.id,
      granted: true,
      method,
      signatureId: !noEv && method !== 'paper_upload' ? `sig-${seq}` : null,
      evidenceFileId: !noEv && method === 'paper_upload' ? `file-${seq}` : null,
      collectedByUserId: 'planner-1',
      grantedAt: NOW,
      createdAt: NOW,
    };
    const issues = validateConsentRecord(rec, documents);
    if (issues.length) {
      $('addErrors').innerHTML = issues.map((i) => `<div class="cons-err">${esc(i.message)}</div>`).join('');
      return;
    }
    records = [...records, rec];
    renderAll();
    $<HTMLSelectElement>('addType').value = type;
    $<HTMLSelectElement>('addMethod').value = method;
    return;
  }
  if (el.id === 'checkBtn') runCheck();
});

$<HTMLInputElement>('strict').addEventListener('change', (e) => {
  strict = (e.target as HTMLInputElement).checked;
  renderAll();
});
$<HTMLInputElement>('within').addEventListener('input', (e) => {
  const v = Number((e.target as HTMLInputElement).value);
  if (Number.isFinite(v) && v > 0) {
    within = v;
    renderExpiring();
  }
});

renderAll();
