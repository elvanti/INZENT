import {
  addMonths,
  buildPerformanceDashboard,
  LOW_RETENTION_THRESHOLD,
  type PerformanceDashboard,
  type PerformanceRow,
  type RecognitionBasis,
  type RetentionResult,
} from '@bozone/shared';
import { contracts, DATA_MONTH, members, targets, teams, viewers } from './demo-data';
import './styles.css';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const state = {
  viewer: 'owner',
  month: DATA_MONTH,
  basis: 'contract' as RecognitionBasis,
  includeInactive: false,
};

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

/** 원 → 만원(소수 첫째 자리). */
const man = (won: number) => `${(won / 10_000).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만`;
const signed = (won: number) => (won > 0 ? `+${man(won)}` : won < 0 ? `−${man(-won)}` : '±0');
const deltaClass = (n: number) => (n > 0 ? 'org-perf-up' : n < 0 ? 'org-perf-down' : '');
const pct = (r: number | null) => (r === null ? '—' : `${r}%`);
const monthLabel = (ym: string) => `${ym.slice(0, 4)}년 ${Number(ym.slice(5))}월`;

const SCOPE_TEXT: Record<PerformanceDashboard['scope'], string> = {
  organization: '조직 전체',
  team: '내 팀과 본인',
  self: '본인',
  assigned: '배정된 설계사',
  none: '볼 수 있는 실적 없음',
};

function kpi(title: string, value: string, sub: Node | string | null, opts: { warn?: boolean; bar?: number; id: string }) {
  const card = h('div', { class: `org-perf-kpi${opts.warn ? ' org-perf-kpi--warn' : ''}`, 'data-kpi': opts.id }, h('h3', {}, title), h('strong', {}, value));
  if (sub !== null) card.append(h('small', {}, sub));
  if (opts.bar !== undefined) {
    const fill = h('i');
    fill.style.width = `${Math.min(100, Math.max(0, opts.bar))}%`;
    card.append(h('div', { class: 'org-perf-bar', role: 'presentation' }, fill));
  }
  return card;
}

function retentionText(r: RetentionResult) {
  return r.eligibleCount === 0 ? '대상 없음' : `${r.retainedCount}/${r.eligibleCount}건 유지`;
}

function renderKpis(d: PerformanceDashboard) {
  const t = d.total;
  const delta = h('span', { class: deltaClass(t.premiumDelta) }, `전월 대비 ${signed(t.premiumDelta)}`);
  const low13 = t.retention13.rate !== null && t.retention13.rate < LOW_RETENTION_THRESHOLD;
  $('kpis').replaceChildren(
    kpi('완료 월납보험료', `${man(t.current.completedPremium)}원`, delta, { id: 'completed' }),
    kpi(
      '목표 달성률',
      pct(t.targetRate),
      t.target === null ? '목표 없음' : `목표 ${man(t.target)}원`,
      t.targetRate === null ? { id: 'target' } : { id: 'target', bar: t.targetRate },
    ),
    kpi('완료 건수', `${t.current.completedCount}건`, `예정 ${t.current.plannedCount}건 · ${man(t.current.plannedPremium)}원`, { id: 'count' }),
    kpi('이탈(실효·해지)', `${t.current.lostCount}건`, `${man(t.current.lostPremium)}원 · 이번 달 완료분 중`, { id: 'lost' }),
    kpi('13회차 유지율', pct(t.retention13.rate), retentionText(t.retention13), { id: 'r13', warn: low13 }),
    kpi('25회차 유지율', pct(t.retention25.rate), retentionText(t.retention25), { id: 'r25' }),
  );
}

const SVG = 'http://www.w3.org/2000/svg';
function s(tag: string, attrs: Record<string, string | number>, text?: string) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== undefined) el.textContent = text;
  return el;
}

/** 완료(진한 막대)와 예정(옅은 막대) 월납보험료. */
function renderTrend(d: PerformanceDashboard) {
  const W = 640;
  const H = 200;
  const top = 22;
  const bottom = 26;
  const n = d.trend.length;
  const slot = W / n;
  const bw = Math.min(28, slot / 3);
  const max = Math.max(1, ...d.trend.flatMap((t) => [t.figures.completedPremium, t.figures.plannedPremium]));
  const y = (v: number) => top + (H - top - bottom) * (1 - v / max);
  const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': '최근 6개월 완료·예정 월납보험료' });
  svg.append(s('line', { x1: 0, x2: W, y1: H - bottom, y2: H - bottom, stroke: 'var(--op-line)' }));
  d.trend.forEach((t, i) => {
    const cx = slot * i + slot / 2;
    const c = t.figures.completedPremium;
    const p = t.figures.plannedPremium;
    const g = s('g', { 'data-month': t.month });
    g.append(
      s('rect', { x: cx - bw - 1, y: y(c), width: bw, height: H - bottom - y(c), rx: 3, fill: 'var(--op-accent)' }),
      s('rect', { x: cx + 1, y: y(p), width: bw, height: H - bottom - y(p), rx: 3, fill: 'var(--op-accent-soft)' }),
      s('text', { x: cx - bw / 2 - 1, y: y(c) - 5, 'text-anchor': 'middle', class: 'org-perf-val' }, c ? man(c) : ''),
      s('text', { x: cx, y: H - 8, 'text-anchor': 'middle' }, `${Number(t.month.slice(5))}월`),
    );
    const title = s('title', {}, `${monthLabel(t.month)} 완료 ${t.figures.completedCount}건 ${man(c)}원, 예정 ${t.figures.plannedCount}건 ${man(p)}원`);
    g.append(title);
    svg.append(g);
  });
  const legend = h(
    'div',
    { class: 'org-perf-legend' },
    h('span', {}, swatch('var(--op-accent)'), '완료'),
    h('span', {}, swatch('var(--op-accent-soft)'), '예정(남은 것)'),
  );
  $('trend').replaceChildren(svg, legend);
}
function swatch(color: string) {
  const i = h('i');
  i.style.background = color;
  return i;
}

const HEAD = ['', '완료', '전월 대비', '목표 달성', '예정', '이탈', '13회차', '25회차'];
function table(id: string, rows: PerformanceRow[], teamName: (r: PerformanceRow) => string | null) {
  const thead = h('thead', {}, h('tr', {}, ...HEAD.map((x) => h('th', { scope: 'col' }, x))));
  const tbody = h('tbody');
  for (const r of rows) {
    const name = h('td', {}, r.name);
    const tn = teamName(r);
    if (tn) name.append(h('small', {}, tn));
    if (r.inactive) name.append(h('span', { class: 'org-perf-badge org-perf-badge--muted' }, '퇴사'));
    if (r.lowRetention) name.append(h('span', { class: 'org-perf-badge', title: `13회차 유지율 ${LOW_RETENTION_THRESHOLD}% 미만` }, '유지율 주의'));
    tbody.append(
      h(
        'tr',
        { 'data-row': r.id, class: r.inactive ? 'org-perf-inactive' : '' },
        name,
        h('td', {}, `${man(r.current.completedPremium)}`, h('small', {}, `${r.current.completedCount}건`)),
        h('td', { class: deltaClass(r.premiumDelta) }, signed(r.premiumDelta)),
        h('td', {}, pct(r.targetRate)),
        h('td', {}, `${man(r.current.plannedPremium)}`, h('small', {}, `${r.current.plannedCount}건`)),
        h('td', {}, r.current.lostCount ? `${r.current.lostCount}건` : '—'),
        h('td', { class: r.lowRetention ? 'org-perf-down' : '' }, pct(r.retention13.rate)),
        h('td', {}, pct(r.retention25.rate)),
      ),
    );
  }
  $(id).replaceChildren(thead, tbody);
}

function render() {
  const v = viewers.find((x) => x.key === state.viewer) ?? viewers[0]!;
  const d = buildPerformanceDashboard(
    v.viewer,
    { members, teams, contracts },
    { month: state.month, basis: state.basis, targets, includeInactive: state.includeInactive },
  );

  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-basis]'))
    b.setAttribute('aria-checked', String(b.dataset.basis === state.basis));

  const scope = $('scope');
  scope.dataset.scope = d.scope;
  scope.replaceChildren(
    `${monthLabel(d.month)} · `,
    h('b', {}, SCOPE_TEXT[d.scope]),
    ` · ${d.basis === 'contract' ? '계약일' : '첫 납입일'} 기준 · 금액 단위 만원(월납보험료)`,
  );

  // 범위가 없거나(none) 다른 조직처럼 볼 수 있는 설계사가 하나도 없으면 빈 화면.
  const none = d.scope === 'none' || (d.planners.length === 0 && d.teams.length === 0);
  $('kpis').hidden = none;
  $('trend').parentElement!.hidden = none;
  $('teamsSec').hidden = none || d.teams.length === 0;
  $('plannersSec').hidden = none || d.planners.length === 0;
  if (none) {
    scope.append(h('p', { class: 'org-perf-empty' }, '이 사용자에게 보여 줄 실적이 없습니다.'));
    return;
  }
  renderKpis(d);
  renderTrend(d);
  const teamById = new Map(teams.map((t) => [t.id, t.name]));
  table('teams', d.teams, () => null);
  table('planners', d.planners, (r) => (r.teamId ? (teamById.get(r.teamId) ?? null) : '팀 없음'));
}

function setup() {
  const vs = $<HTMLSelectElement>('viewer');
  vs.replaceChildren(...viewers.map((v) => h('option', { value: v.key }, v.label)));
  vs.addEventListener('change', () => {
    state.viewer = vs.value;
    render();
  });

  const ms = $<HTMLSelectElement>('month');
  ms.replaceChildren(
    ...Array.from({ length: 12 }, (_, i) => addMonths(DATA_MONTH, -i)).map((ym) => h('option', { value: ym }, monthLabel(ym))),
  );
  ms.addEventListener('change', () => {
    state.month = ms.value;
    render();
  });

  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-basis]'))
    b.addEventListener('click', () => {
      state.basis = b.dataset.basis as RecognitionBasis;
      render();
    });

  const inactive = $<HTMLInputElement>('inactive');
  inactive.addEventListener('change', () => {
    state.includeInactive = inactive.checked;
    render();
  });
  render();
}

setup();
