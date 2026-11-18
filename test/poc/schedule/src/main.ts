// 일정관리 PoC 화면. 판정·계산은 모두 packages/shared/src/schedule 엔진이 한다.
import {
  SCHEDULE_KINDS,
  SCHEDULE_KIND_LABELS,
  SCHEDULE_UNRESOLVED_LABELS,
  buildScheduleEvents,
  filterVisibleScheduleSources,
  scheduleMonthCalendar,
  scheduleMonthGridRange,
  scheduleShiftMonth,
  scheduleUpcomingTouches,
  scheduleWeekday,
  type ScheduleEvent,
  type ScheduleKind,
} from '@bozone/shared';
import { demoSources, plannerNames, TODAY, viewers } from './demo-data';
import './styles.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일'];
const MAX_PILLS = 3;

const data = demoSources();
const state = {
  viewer: 'planner',
  tab: 'calendar' as 'calendar' | 'touch',
  year: Number(TODAY.slice(0, 4)),
  month: Number(TODAY.slice(5, 7)),
  selected: TODAY,
  kinds: new Set<ScheduleKind>(SCHEDULE_KINDS),
};

const currentViewer = () => viewers[state.viewer]!.viewer;
const visible = () => filterVisibleScheduleSources(currentViewer(), data);
const kindsOpt = () => ({ kinds: [...state.kinds] });
const showPlanner = () => ['owner', 'admin'].includes(currentViewer().role);

const formatPhone = (p: string | null) => (p && p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : (p ?? ''));
const formatDay = (date: string) =>
  `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일(${WEEKDAYS[scheduleWeekday(date)]})`;
const formatTime = (t: string) => {
  const h = Number(t.slice(0, 2));
  return `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${t.slice(3)}`;
};

function eventLine(e: ScheduleEvent): string {
  const done = e.consultStatus === 'done' ? '<span class="sched-badge sched-badge--done">완료</span>' : '';
  const time = e.time ? `<span class="sched-time">${formatTime(e.time)}</span>` : '<span class="sched-time">종일</span>';
  const detail = [e.detail, e.memo].filter(Boolean).map(esc).join(' · ');
  const planner = showPlanner() ? `<span class="sched-planner">담당 ${esc(plannerNames[e.ownerUserId] ?? e.ownerUserId)}</span>` : '';
  return `${time}
    <span class="sched-kind sched-kind--${e.kind}">${SCHEDULE_KIND_LABELS[e.kind]}</span>
    <div class="sched-item-main">
      <strong>${esc(e.customerName)}</strong> <span>${esc(e.title)}</span> ${done}
      ${detail ? `<p class="sched-detail">${detail}</p>` : ''}
      <p class="sched-meta">${esc(formatPhone(e.phone))} ${planner}</p>
    </div>`;
}

function renderKinds() {
  $('kinds').innerHTML = SCHEDULE_KINDS.map(
    (k) =>
      `<button type="button" class="sched-chip sched-kind--${k}" data-kind="${k}" aria-pressed="${state.kinds.has(k)}">${SCHEDULE_KIND_LABELS[k]}</button>`,
  ).join('');
}

function renderUnresolved() {
  const { unresolved } = buildScheduleEvents(visible(), { from: TODAY, to: TODAY }, kindsOpt());
  const sec = $('unresolved');
  sec.hidden = unresolved.length === 0;
  sec.innerHTML = `<strong>날짜를 정하지 못한 항목 ${unresolved.length}건</strong> — 고객상세에서 고쳐 주세요.
    <ul>${unresolved
      .map((u) => `<li data-source="${esc(u.sourceId)}">${esc(u.customerName || '(고객 없음)')} · ${SCHEDULE_KIND_LABELS[u.kind]} '${esc(u.raw)}' — ${SCHEDULE_UNRESOLVED_LABELS[u.reason]}</li>`)
      .join('')}</ul>`;
}

function renderCalendar() {
  const range = scheduleMonthGridRange(state.year, state.month);
  const { events } = buildScheduleEvents(visible(), range, kindsOpt());
  const cal = scheduleMonthCalendar(state.year, state.month, events, TODAY);
  $('monthTitle').textContent = `${state.year}년 ${state.month}월`;
  $('monthCount').textContent = `${cal.weeks.flat().filter((d) => d.inMonth).reduce((n, d) => n + d.events.length, 0)}건`;

  const head = WEEKDAYS.map((w, i) => `<div class="sched-dow${i >= 5 ? ' is-weekend' : ''}" role="columnheader">${w}</div>`).join('');
  const cells = cal.weeks
    .flat()
    .map((d) => {
      const cls = ['sched-day', d.inMonth ? '' : 'is-out', d.isToday ? 'is-today' : '', d.date === state.selected ? 'is-selected' : '', d.weekday >= 5 ? 'is-weekend' : '']
        .filter(Boolean)
        .join(' ');
      const pills = d.events
        .slice(0, MAX_PILLS)
        .map((e) => `<span class="sched-pill sched-kind--${e.kind}" title="${esc(e.customerName)} ${esc(e.title)}">${esc(e.customerName)}</span>`)
        .join('');
      const more = d.events.length > MAX_PILLS ? `<span class="sched-more">+${d.events.length - MAX_PILLS}</span>` : '';
      const dots = d.events.map((e) => `<i class="sched-dot sched-kind--${e.kind}"></i>`).join('');
      return `<button type="button" role="gridcell" class="${cls}" data-date="${d.date}" data-count="${d.events.length}" aria-label="${formatDay(d.date)} 일정 ${d.events.length}건">
        <span class="sched-daynum">${d.day}</span><span class="sched-pills">${pills}${more}</span><span class="sched-dots">${dots}</span></button>`;
    })
    .join('');
  $('grid').innerHTML = head + cells;

  const dayEvents = buildScheduleEvents(visible(), { from: state.selected, to: state.selected }, kindsOpt()).events;
  $('dayTitle').textContent = `${formatDay(state.selected)} 일정 ${dayEvents.length}건`;
  $('dayList').innerHTML =
    dayEvents.map((e) => `<li class="sched-item" data-kind="${e.kind}" data-id="${esc(e.id)}">${eventLine(e)}</li>`).join('') ||
    '<li class="sched-empty">일정이 없습니다.</li>';
}

function renderTouch() {
  const touches = scheduleUpcomingTouches(visible(), TODAY, kindsOpt());
  $('touchList').innerHTML =
    touches
      .map(
        (t) =>
          `<li class="sched-item sched-touch${t.overdue ? ' is-overdue' : ''}" data-kind="${t.event.kind}">
            <span class="sched-dday">${t.ddayLabel}</span>
            <span class="sched-date">${formatDay(t.event.date)}${t.overdue ? '<em>완료 표시 없음</em>' : ''}</span>
            ${eventLine(t.event)}
          </li>`,
      )
      .join('') || '<li class="sched-empty">다가오는 일정이 없습니다.</li>';
}

function render() {
  const v = currentViewer();
  $('scopeNote').textContent =
    v.role === 'owner' || v.role === 'admin'
      ? '조직 전체 고객의 일정을 봅니다.'
      : v.role === 'assistant'
        ? `배정된 설계사(${(v.assignedPlannerIds ?? []).map((id) => plannerNames[id] ?? id).join(', ')})의 일정을 봅니다.`
        : '내 고객의 일정을 봅니다.';
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) btn.setAttribute('aria-selected', String(btn.dataset.tab === state.tab));
  $('calendarSec').hidden = state.tab !== 'calendar';
  $('touchSec').hidden = state.tab !== 'touch';
  renderKinds();
  renderUnresolved();
  renderCalendar();
  renderTouch();
}

const viewerSel = $<HTMLSelectElement>('viewer');
viewerSel.innerHTML = Object.entries(viewers)
  .map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`)
  .join('');
viewerSel.addEventListener('change', () => {
  state.viewer = viewerSel.value;
  render();
});

$('kinds').addEventListener('click', (ev) => {
  const k = (ev.target as HTMLElement).closest<HTMLElement>('[data-kind]')?.dataset.kind as ScheduleKind | undefined;
  if (!k) return;
  if (state.kinds.has(k)) state.kinds.delete(k);
  else state.kinds.add(k);
  if (state.kinds.size === 0) SCHEDULE_KINDS.forEach((x) => state.kinds.add(x)); // 하나도 안 고르면 전체
  render();
});

const go = (delta: number) => {
  Object.assign(state, scheduleShiftMonth(state.year, state.month, delta));
  render();
};
$('prevMonth').addEventListener('click', () => go(-1));
$('nextMonth').addEventListener('click', () => go(1));
$('thisMonth').addEventListener('click', () => {
  Object.assign(state, { year: Number(TODAY.slice(0, 4)), month: Number(TODAY.slice(5, 7)), selected: TODAY });
  render();
});

$('grid').addEventListener('click', (ev) => {
  const date = (ev.target as HTMLElement).closest<HTMLElement>('[data-date]')?.dataset.date;
  if (!date) return;
  state.selected = date;
  if (date.slice(0, 7) !== `${state.year}-${String(state.month).padStart(2, '0')}`) {
    Object.assign(state, { year: Number(date.slice(0, 4)), month: Number(date.slice(5, 7)) });
  }
  render();
});

for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) {
  btn.addEventListener('click', () => {
    state.tab = btn.dataset.tab as typeof state.tab;
    render();
  });
}

render();
