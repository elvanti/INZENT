import {
  INSURER_CATEGORIES,
  INSURER_CATEGORY_LABELS,
  KLIA_DISCLOSURE,
  KNIA_DISCLOSURE,
  filterInsurers,
  insurerInitials,
  parseFavorites,
  safeUrl,
  telHref,
  toggleFavorite,
  type Insurer,
  type PortalLink,
  type PortalNumber,
  type PortalTab,
} from '@bozone/shared';
import './styles.css';

const FAV_KEY = 'bozone_insurer_portal_favorites_v1';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

let tab: PortalTab = 'all';
let query = '';
let favorites = parseFavorites(load());

function load(): string | null {
  try {
    return localStorage.getItem(FAV_KEY);
  } catch {
    return null;
  }
}
function save() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(favorites));
  } catch {
    /* 사생활 보호 창 등: 즐겨찾기는 이번 화면에서만 유지 */
  }
}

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

let toastTimer = 0;
function toast(msg: string) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (t.hidden = true), 1800);
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} 복사됨: ${text}`);
  } catch {
    toast('복사하지 못했습니다. 길게 눌러 직접 복사하세요.');
  }
}

function extLink(link: PortalLink, cls = 'ins-portal-link') {
  const href = safeUrl(link.url);
  return href
    ? h('a', { class: cls, href, target: '_blank', rel: 'noopener noreferrer' }, link.label)
    : h('span', { class: cls }, link.label);
}

function copyBtn(text: string, what: string) {
  const b = h('button', { type: 'button', class: 'ins-portal-copy', 'aria-label': `${what} 복사` }, '복사');
  b.addEventListener('click', () => void copy(text, what));
  return b;
}

// 로고는 npm run logos 로 받은 public/logos/logos.json(id → 파일). 없거나 못 읽으면 이름 글자 배지.
let logos: Record<string, string> = {};

function badge(i: Insurer) {
  const fallback = () => h('span', { class: `ins-portal-badge ins-portal-badge--${i.category}`, 'aria-hidden': 'true' }, insurerInitials(i.name));
  const file = logos[i.id];
  if (!file) return fallback();
  const img = h('img', { class: 'ins-portal-logo', src: `${import.meta.env.BASE_URL}logos/${encodeURIComponent(file)}`, alt: '', loading: 'lazy' });
  img.addEventListener('error', () => img.replaceWith(fallback()), { once: true });
  return img;
}

function star(i: Insurer) {
  const on = favorites.includes(i.id);
  const b = h(
    'button',
    { type: 'button', class: 'ins-portal-star', 'aria-pressed': String(on), 'aria-label': `${i.name} 즐겨찾기` },
    on ? '★' : '☆',
  );
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    favorites = toggleFavorite(favorites, i.id);
    save();
    const now = favorites.includes(i.id);
    b.textContent = now ? '★' : '☆'; // 모달 안 별표는 다시 그리지 않으므로 직접 바꾼다
    b.setAttribute('aria-pressed', String(now));
    render();
  });
  return b;
}

// ── 탭·카드
function renderTabs() {
  const count = (t: PortalTab) => filterInsurers(t, '', favorites).length;
  const tabs: [PortalTab, string][] = [
    ['all', '전체'],
    ...INSURER_CATEGORIES.map((c): [PortalTab, string] => [c, INSURER_CATEGORY_LABELS[c]]),
    ['favorites', '즐겨찾기'],
  ];
  $('tabs').replaceChildren(
    ...tabs.map(([key, label]) => {
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === key), 'data-tab': key }, `${label} `, h('small', {}, String(count(key))));
      b.addEventListener('click', () => {
        tab = key;
        render();
      });
      return b;
    }),
  );
}

// 타일은 로고만. 이름은 화면 읽기용(aria-label)과 로고가 없을 때만 보인다.
function tile(i: Insurer) {
  const file = logos[i.id];
  const name = () => h('b', {}, i.name);
  let face: HTMLElement = name();
  if (file) {
    const img = h('img', { class: 'ins-portal-tile-logo', src: `${import.meta.env.BASE_URL}logos/${encodeURIComponent(file)}`, alt: '' });
    img.addEventListener('error', () => img.replaceWith(name()), { once: true });
    face = img;
  }
  const open = h('button', { type: 'button', class: 'ins-portal-tile', 'data-open': i.id, 'aria-label': i.name, title: i.name }, face);
  open.addEventListener('click', () => openDetail(i));
  return h('li', { class: 'ins-portal-card' }, open, star(i));
}

function renderGrid() {
  const list = filterInsurers(tab, query, favorites);
  $('empty').hidden = list.length > 0;
  if (!list.length) $('empty').textContent = tab === 'favorites' && !query ? '별(☆)을 눌러 자주 쓰는 보험사를 고정하세요.' : '찾는 보험사가 없습니다.';
  // 전체 탭은 분류별로 묶어 보여 주고, 나머지(분류·즐겨찾기·검색 결과)는 한 묶음.
  const groups = tab === 'all' ? INSURER_CATEGORIES.map((c) => [INSURER_CATEGORY_LABELS[c], list.filter((i) => i.category === c)] as const) : [[null, list] as const];
  $('grid').replaceChildren(
    ...groups
      .filter(([, items]) => items.length)
      .map(([title, items]) =>
        h(
          'section',
          { class: 'ins-portal-group' },
          title ? h('h2', {}, title, h('small', {}, ` ${items.length}`)) : null,
          h('ul', { class: 'ins-portal-tiles' }, ...items.map(tile)),
        ),
      ),
  );
}

function render() {
  renderTabs();
  renderGrid();
}

// ── 상세 모달
function section(title: string, ...rows: (Node | null)[]) {
  return h('section', { class: 'ins-portal-sec' }, h('h3', {}, title), ...rows);
}

function linkRow(link: PortalLink, copyable: boolean) {
  return h('div', { class: 'ins-portal-row' }, extLink(link), copyable ? copyBtn(link.url, '주소') : null);
}

function numberRow(n: PortalNumber, kind: 'tel' | 'fax') {
  const href = telHref(n.number);
  const num = kind === 'tel' && href ? h('a', { href, class: 'ins-portal-num' }, n.number) : h('span', { class: 'ins-portal-num' }, n.number);
  return h('div', { class: 'ins-portal-row' }, h('span', { class: 'ins-portal-label' }, n.label), num, copyBtn(n.number, kind === 'tel' ? '전화번호' : '팩스번호'));
}

function openDetail(i: Insurer) {
  const dlg = $<HTMLDialogElement>('detail');
  const close = h('button', { type: 'button', class: 'ins-portal-close', 'aria-label': '닫기' }, '✕');
  close.addEventListener('click', () => dlg.close());
  const assoc = i.category === 'life' ? KLIA_DISCLOSURE : i.category === 'nonlife' ? KNIA_DISCLOSURE : null;

  const head = h('header', { class: 'ins-portal-modal-head' }, badge(i), h('h2', { id: 'detailTitle' }, i.name), star(i), close);
  if (i.infoOnly) {
    dlg.replaceChildren(head, section('1) 홈페이지', ...i.design.map((l) => linkRow(l, false))), section('2) 고객센터', ...i.phones.map((n) => numberRow(n, 'tel'))));
    if (!dlg.open) dlg.showModal();
    return;
  }
  dlg.replaceChildren(
    head,
    section('1) 설계페이지 바로가기', ...i.design.map((l) => linkRow(l, true))),
    section('2) 고객센터', ...i.phones.map((n) => numberRow(n, 'tel'))),
    section('3) 약관 확인', ...i.policy.map((l) => linkRow(l, false)), assoc && !i.policy.includes(assoc) ? linkRow(assoc, false) : null),
    section(
      '4) 청구 팩스',
      ...i.fax.map((n) => numberRow(n, 'fax')),
      i.faxNote ? h('p', { class: 'ins-portal-hint' }, i.faxNote) : null,
    ),
  );
  if (!dlg.open) dlg.showModal();
}

// 모달 바깥(배경) 클릭으로 닫기. 모달 안 별표를 누르면 목록도 다시 그린다.
$<HTMLDialogElement>('detail').addEventListener('click', (e) => {
  const dlg = e.currentTarget as HTMLDialogElement;
  if (e.target === dlg) dlg.close();
});
$<HTMLDialogElement>('detail').addEventListener('close', () => render());

$<HTMLInputElement>('search').addEventListener('input', (e) => {
  query = (e.target as HTMLInputElement).value;
  renderGrid();
});

render();
fetch(`${import.meta.env.BASE_URL}logos/logos.json`)
  .then((r) => (r.ok ? r.json() : {}))
  .then((m: unknown) => {
    // 같은 출처의 파일이지만 모양은 확인한다: 문자열 값만, 경로 문자 없이.
    if (m && typeof m === 'object') logos = Object.fromEntries(Object.entries(m).filter((e): e is [string, string] => typeof e[1] === 'string' && /^[\w.-]+$/.test(e[1])));
    render();
  })
  .catch(() => {});
