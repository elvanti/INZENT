import {
  canEditConsultation,
  cancelConsultation,
  CONSULT_MEMO_MAX,
  CONSULT_STAGE_LABELS,
  CONSULT_STAGES,
  CONSULT_STATE_LABELS,
  consultationState,
  customerProgress,
  filterConsultations,
  filterVisibleConsultations,
  findTimeConflicts,
  formatTime12,
  markConsultationDone,
  parseConsultationInput,
  PIPELINE_STAGES,
  registrablePlannerIds,
  summarizeConsultations,
  type Consultation,
  type ConsultationField,
  type ConsultState,
  type ConsultStage,
} from '@bozone/shared';
import { demoConsultations, NOW, plannerNames, TENANT, viewers } from './demo-data';
import './styles.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** 작은 DOM 헬퍼. 글자는 모두 textContent 로 넣는다. */
function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string | null)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) if (c !== null) el.append(c);
  return el;
}

const monthStart = NOW.slice(0, 8) + '01';
const monthEnd = (() => {
  const [y, m] = [Number(NOW.slice(0, 4)), Number(NOW.slice(5, 7))];
  return `${NOW.slice(0, 8)}${new Date(Date.UTC(y, m, 0)).getUTCDate()}`;
})();

let data: Consultation[] = demoConsultations();
let nextId = 1;
const state = {
  viewer: 'planner',
  from: monthStart,
  to: monthEnd,
  stage: undefined as ConsultStage | undefined,
  consultState: undefined as ConsultState | undefined,
  query: '',
  tab: 'list' as 'list' | 'progress',
};

const current = () => viewers[state.viewer]!.viewer;
const visible = () => filterVisibleConsultations(current(), data);

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
function dateLabel(at: string) {
  const d = new Date(`${at.slice(0, 10)}T00:00:00Z`);
  return `${Number(at.slice(5, 7))}월 ${Number(at.slice(8, 10))}일(${WEEK[d.getUTCDay()]}) ${formatTime12(at.slice(11, 16))}`;
}

function renderTotals(list: Consultation[]) {
  const s = summarizeConsultations(list, { from: state.from, to: state.to }, NOW);
  const card = (id: string, title: string, value: string, warn = false) =>
    h('div', { class: `consult-total${warn ? ' consult-total--warn' : ''}`, 'data-total': id }, h('span', {}, title), h('strong', {}, value));
  $('totals').replaceChildren(
    card('customers', '상담 고객', `${s.customerCount}명`),
    card('scheduled', '예정', `${s.scheduledCount}회`),
    card('overdue', '지난 예정', `${s.overdueCount}회`, s.overdueCount > 0),
    card('done', '완료', `${s.doneCount}회`),
  );
  $('stages').replaceChildren(
    ...s.stages.map((r, i) => {
      const b = h(
        'button',
        { type: 'button', class: 'consult-stage', 'data-stage': r.stage, 'aria-pressed': String(state.stage === r.stage) },
        h('em', {}, r.stage === 'other' ? '' : String(i + 1)),
        h('b', {}, CONSULT_STAGE_LABELS[r.stage]),
        h('span', {}, `예정 ${r.scheduled} · 완료 ${r.done}`),
      );
      b.addEventListener('click', () => {
        state.stage = state.stage === r.stage ? undefined : r.stage;
        render();
      });
      return b;
    }),
  );
}

function badge(st: ConsultState) {
  return h('span', { class: `consult-badge consult-badge--${st}` }, CONSULT_STATE_LABELS[st]);
}

function renderList(list: Consultation[]) {
  const rows = filterConsultations(
    list,
    { from: state.from, to: state.to, stage: state.stage, state: state.consultState, query: state.query },
    NOW,
  );
  const clear = $('clearStage');
  clear.hidden = state.stage === undefined;
  clear.textContent = state.stage ? `${CONSULT_STAGE_LABELS[state.stage]} ✕` : '';
  if (rows.length === 0) {
    $('list').replaceChildren(h('li', { class: 'consult-empty' }, '조건에 맞는 상담이 없습니다.'));
    return;
  }
  const v = current();
  $('list').replaceChildren(
    ...rows.map((c) => {
      const st = consultationState(c, NOW);
      const actions = h('div', { class: 'consult-row-actions' });
      if (canEditConsultation(v, c) && (st === 'upcoming' || st === 'overdue')) {
        const done = h('button', { type: 'button', class: 'consult-btn consult-btn--small', 'data-act': 'done' }, '완료');
        const cancel = h('button', { type: 'button', class: 'consult-btn consult-btn--small', 'data-act': 'cancel' }, '취소');
        done.addEventListener('click', () => update(c.id, markConsultationDone));
        cancel.addEventListener('click', () => update(c.id, cancelConsultation));
        actions.append(done, cancel);
      }
      const meta = [CONSULT_STAGE_LABELS[c.stage], c.customerId === null ? '가망' : null, c.place?.address ?? null, v.role === 'planner' ? null : `담당 ${plannerNames[c.plannerUserId] ?? c.plannerUserId}`]
        .filter((x): x is string => x !== null)
        .join(' · ');
      return h(
        'li',
        { class: `consult-row consult-row--${st}`, 'data-id': c.id, 'data-state': st },
        h('div', { class: 'consult-when' }, dateLabel(c.at)),
        h('div', { class: 'consult-who' }, h('strong', {}, c.customerName), badge(st)),
        h('div', { class: 'consult-meta' }, meta),
        c.memo ? h('p', { class: 'consult-memo' }, c.memo) : null,
        actions.childElementCount > 0 ? actions : null,
      );
    }),
  );
}

function renderProgress(list: Consultation[]) {
  const rows = customerProgress(list, NOW);
  if (rows.length === 0) {
    $('progress').replaceChildren(h('li', { class: 'consult-empty' }, '상담 기록이 없습니다.'));
    return;
  }
  $('progress').replaceChildren(
    ...rows.map((p) => {
      const reached = p.furthestStage === null ? -1 : PIPELINE_STAGES.indexOf(p.furthestStage);
      const steps = h(
        'ol',
        { class: 'consult-steps', 'aria-label': `가장 멀리 간 단계: ${p.furthestStage ? CONSULT_STAGE_LABELS[p.furthestStage] : '없음'}` },
        ...PIPELINE_STAGES.map((s, i) => h('li', { class: i <= reached ? 'is-on' : '', title: CONSULT_STAGE_LABELS[s] }, CONSULT_STAGE_LABELS[s].slice(0, 2))),
      );
      const lines = [
        p.next ? `다음: ${dateLabel(p.next.at)} ${CONSULT_STAGE_LABELS[p.next.stage]}` : '다음 예정 없음',
        p.lastDone ? `최근 완료: ${dateLabel(p.lastDone.at)} ${CONSULT_STAGE_LABELS[p.lastDone.stage]}` : null,
      ].filter((x): x is string => x !== null);
      return h(
        'li',
        { class: 'consult-row', 'data-key': p.key },
        h('div', { class: 'consult-who' }, h('strong', {}, p.customerName), p.customerId === null ? h('span', { class: 'consult-badge' }, '가망') : null, p.overdueCount > 0 ? h('span', { class: 'consult-badge consult-badge--overdue' }, `지난 예정 ${p.overdueCount}`) : null),
        steps,
        h('div', { class: 'consult-meta' }, lines.join(' · ')),
      );
    }),
  );
}

function render() {
  const v = current();
  const list = visible();
  const canRegister = v.tenantId === TENANT && v.role !== 'owner' && v.role !== 'admin' && registrablePlannerIds(v).length > 0;
  $('openForm').hidden = !canRegister;
  const note =
    v.tenantId !== TENANT
      ? '이 조직의 상담 기록을 볼 수 없습니다.'
      : v.role === 'owner' || v.role === 'admin'
        ? '조직 전체 상담을 봅니다. 대표·관리자는 열람만 할 수 있습니다.'
        : v.role === 'assistant'
          ? '배정된 설계사의 상담을 대신 등록·수정합니다.'
          : '내 상담만 보입니다.';
  $('scopeNote').textContent = note;
  $('scopeNote').dataset.count = String(list.length);
  renderTotals(list);
  $('tabList').setAttribute('aria-selected', String(state.tab === 'list'));
  $('tabProgress').setAttribute('aria-selected', String(state.tab === 'progress'));
  $('listSec').hidden = state.tab !== 'list';
  $('progressSec').hidden = state.tab !== 'progress';
  if (state.tab === 'list') renderList(list);
  else renderProgress(list);
}

function update(id: string, fn: (c: Consultation) => Consultation) {
  data = data.map((c) => (c.id === id ? fn(c) : c));
  render();
}

// ---- 등록 폼 ----
const dialog = $<HTMLDialogElement>('form');
const formEl = $<HTMLFormElement>('formEl');
const field = <T extends HTMLElement>(name: string) => formEl.elements.namedItem(name) as unknown as T;
let conflictAck = '';

function setupForm() {
  field<HTMLSelectElement>('stage').replaceChildren(h('option', { value: '' }, '선택'), ...CONSULT_STAGES.map((s) => h('option', { value: s }, CONSULT_STAGE_LABELS[s])));
  field<HTMLSelectElement>('hour').replaceChildren(...Array.from({ length: 12 }, (_, i) => h('option', { value: String(i + 1) }, `${i + 1}시`)));
  field<HTMLSelectElement>('minute').replaceChildren(...Array.from({ length: 12 }, (_, i) => h('option', { value: String(i * 5) }, `${String(i * 5).padStart(2, '0')}분`)));
  const memo = field<HTMLTextAreaElement>('memo');
  memo.addEventListener('input', () => ($('memoCount').textContent = `${memo.value.length.toLocaleString('ko-KR')} / ${CONSULT_MEMO_MAX.toLocaleString('ko-KR')}자`));
  // 등록 고객 이름을 고르면 연락처를 채운다(같은 이름이 여럿이면 채우지 않음).
  field<HTMLInputElement>('customerName').addEventListener('change', (e) => {
    const name = (e.target as HTMLInputElement).value.trim();
    const hits = new Map(visible().filter((c) => c.customerName === name).map((c) => [c.customerId ?? c.phone, c]));
    const only = hits.size === 1 ? [...hits.values()][0] : undefined;
    if (only?.phone) field<HTMLInputElement>('phone').value = only.phone.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3');
  });
  formEl.addEventListener('input', () => {
    conflictAck = '';
    $('conflict').hidden = true;
    $('saveForm').textContent = '저장';
  });
  $('cancelForm').addEventListener('click', () => dialog.close());
  formEl.addEventListener('submit', (e) => {
    e.preventDefault();
    save();
  });
}

function openForm() {
  formEl.reset();
  const v = current();
  const planners = registrablePlannerIds(v);
  field<HTMLSelectElement>('planner').replaceChildren(...planners.map((id) => h('option', { value: id }, plannerNames[id] ?? id)));
  $('plannerRow').hidden = planners.length < 2 && v.role !== 'assistant';
  $('customerNames').replaceChildren(...[...new Set(visible().map((c) => c.customerName))].map((n) => h('option', { value: n })));
  field<HTMLInputElement>('date').value = NOW.slice(0, 10);
  field<HTMLSelectElement>('noon').value = 'pm';
  field<HTMLSelectElement>('hour').value = '3';
  $('memoCount').textContent = `0 / ${CONSULT_MEMO_MAX.toLocaleString('ko-KR')}자`;
  clearErrors();
  conflictAck = '';
  $('conflict').hidden = true;
  $('saveForm').textContent = '저장';
  dialog.showModal();
}

const FIELD_EL: Record<ConsultationField, string> = {
  customerName: 'customerName',
  phone: 'phone',
  stage: 'stage',
  date: 'date',
  time: 'hour',
  memo: 'memo',
  address: 'addressDetail',
};

function clearErrors() {
  formEl.querySelectorAll('.consult-error').forEach((n) => n.remove());
  formEl.querySelectorAll('[aria-invalid]').forEach((n) => n.removeAttribute('aria-invalid'));
}

function save() {
  clearErrors();
  const val = (n: string) => field<HTMLInputElement>(n).value;
  const name = val('customerName').trim();
  const known = visible().find((c) => c.customerName === name && c.customerId !== null);
  const r = parseConsultationInput({
    customerId: known?.customerId ?? null,
    customerName: name,
    phone: val('phone'),
    stage: val('stage'),
    date: val('date'),
    noon: val('noon'),
    hour: val('hour'),
    minute: val('minute'),
    memo: val('memo'),
    address: val('address'),
    addressDetail: val('addressDetail'),
  });
  if (!r.ok) {
    for (const err of r.errors) {
      const el = field<HTMLElement>(FIELD_EL[err.field]);
      el.setAttribute('aria-invalid', 'true');
      const host = err.field === 'time' ? formEl.querySelector('[data-field="time"]')! : el.closest('label')!;
      host.after(h('p', { class: 'consult-error', 'data-error': err.field, role: 'alert' }, err.message));
    }
    return;
  }
  const plannerUserId = val('planner') || current().userId;
  const conflicts = findTimeConflicts(data, { plannerUserId, at: r.value.at });
  const ackKey = `${plannerUserId}|${r.value.at}`;
  if (conflicts.length > 0 && conflictAck !== ackKey) {
    conflictAck = ackKey;
    const box = $('conflict');
    box.textContent = `1시간 안에 다른 상담이 있습니다: ${conflicts.map((c) => `${formatTime12(c.at.slice(11))} ${c.customerName}`).join(', ')}. 그래도 저장하려면 한 번 더 누르세요.`;
    box.hidden = false;
    $('saveForm').textContent = '그래도 저장';
    return;
  }
  data = [...data, { id: `n${nextId++}`, tenantId: TENANT, plannerUserId, status: 'scheduled', ...r.value }];
  dialog.close();
  // 새 상담이 보이도록 기간에 넣는다.
  const d = r.value.at.slice(0, 10);
  if (d < state.from) state.from = d;
  if (d > state.to) state.to = d;
  syncInputs();
  state.tab = 'list';
  render();
}

// ---- 컨트롤 ----
function syncInputs() {
  $<HTMLInputElement>('from').value = state.from;
  $<HTMLInputElement>('to').value = state.to;
}

function setup() {
  const sel = $<HTMLSelectElement>('viewer');
  sel.replaceChildren(...Object.entries(viewers).map(([k, v]) => h('option', { value: k }, v.label)));
  sel.value = state.viewer;
  sel.addEventListener('change', () => {
    state.viewer = sel.value;
    render();
  });
  syncInputs();
  $('from').addEventListener('change', (e) => {
    state.from = (e.target as HTMLInputElement).value || monthStart;
    render();
  });
  $('to').addEventListener('change', (e) => {
    state.to = (e.target as HTMLInputElement).value || monthEnd;
    render();
  });
  $('thisMonth').addEventListener('click', () => {
    state.from = monthStart;
    state.to = monthEnd;
    syncInputs();
    render();
  });
  $('state').addEventListener('change', (e) => {
    state.consultState = ((e.target as HTMLSelectElement).value || undefined) as ConsultState | undefined;
    render();
  });
  $('query').addEventListener('input', (e) => {
    state.query = (e.target as HTMLInputElement).value;
    render();
  });
  $('clearStage').addEventListener('click', () => {
    state.stage = undefined;
    render();
  });
  for (const t of ['tabList', 'tabProgress']) {
    $(t).addEventListener('click', (e) => {
      state.tab = (e.currentTarget as HTMLElement).dataset.tab as 'list' | 'progress';
      render();
    });
  }
  $('openForm').addEventListener('click', openForm);
  setupForm();
  render();
}

setup();
