import { DOCTORS, LIFE_INSURERS, NON_LIFE_INSURERS } from './data.js';
import { binderPages, type BinderState } from './state.js';
import { BINDER_TEMPLATES } from './templates.js';
import type { BinderPage, BinderTheme, DoctorTableKey, Pair } from './types.js';

/**
 * 페이지를 A4 HTML 문자열로 그린다(원본 HTML 의 렌더러를 옮긴 것). 클래스 이름은 Tailwind 유틸리티 표기지만 스타일은
 * 웹의 binder 스타일시트(이 클래스들만 뽑아 만든 것)가 준다.
 * 인라인 style 은 CSP(style-src 'self')가 막으므로 data-style 에 두고, 화면이 CSSOM(el.style.cssText)으로 적용한다.
 * 화면이 다는 훅: data-pet-field / data-pet-memo(contenteditable), data-img-slot="pet_profile_photo",
 * data-toggle-exclude="<번호>", data-sync="customerName|plannerName|companyName|phone|faxOrEmail".
 */

export interface BinderAssets {
  /** 표지 하단 사진 */
  cover?: string;
  /** 명의 LIST 우상단 원형 사진 */
  doctor?: string;
  /** 보험 전문가 소개 카드 4장 */
  expertCards?: readonly string[];
}

export interface BinderRenderOptions {
  assets?: BinderAssets;
  /** 화면용 페이지 위 막대(인쇄 포함/제외 버튼). 인쇄 전용 출력이면 false. 기본 true. */
  controls?: boolean;
}

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v: string): string => v.replace(/[&<>"']/g, (c) => ESC[c]!);

/** 이미지 주소는 상대 경로·http(s)·data:image 만 받는다. */
const safeSrc = (v: string | undefined): string =>
  v && /^(data:image\/|https?:\/\/|\/|\.{0,2}\/|[\w-]+\/)/.test(v) ? esc(v) : '';

const CATEGORY_TINTS = [
  '#F9FAFB',
  '#F2F9F6',
  '#FFFDF2',
  '#FDF4F5',
  '#F3F7FC',
  '#F9F5FF',
  '#FFF8F1',
  '#F4FAF3',
  '#FDF6F0',
];

const CHANGE_NOTICE_SVGS = [
  `<svg class="w-16 h-16" viewBox="0 0 64 64" fill="none"><rect x="10" y="20" width="44" height="32" rx="6" fill="#E2E8F0" stroke="#334155" stroke-width="2.5"/><path d="M24 20V15C24 13.3431 25.3431 12 27 12H37C38.6569 12 40 13.3431 40 15V20" stroke="#334155" stroke-width="2.5"/><path d="M10 33H54" stroke="#334155" stroke-width="2.5"/><rect x="28" y="29" width="8" height="8" rx="2" fill="#F59E0B" stroke="#334155" stroke-width="2"/></svg>`,
  `<svg class="w-16 h-16" viewBox="0 0 64 64" fill="none"><circle cx="32" cy="32" r="22" fill="#E2E8F0" stroke="#334155" stroke-width="2.5"/><circle cx="32" cy="32" r="15" fill="#FFFFFF" stroke="#334155" stroke-width="2"/><circle cx="32" cy="32" r="5" fill="#3B82F6" stroke="#334155" stroke-width="2"/><path d="M17 32H27M37 32H47M32 37V47" stroke="#334155" stroke-width="3" stroke-linecap="round"/></svg>`,
  `<svg class="w-16 h-16" viewBox="0 0 64 64" fill="none"><path d="M12 30L32 13L52 30" stroke="#334155" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M17 27V50H47V27" fill="#E2E8F0" stroke="#334155" stroke-width="2.5"/><rect x="27" y="36" width="10" height="14" rx="2" fill="#10B981" stroke="#334155" stroke-width="2"/></svg>`,
  `<svg class="w-16 h-16" viewBox="0 0 64 64" fill="none"><path d="M10 50L28 18L40 38L46 28L54 50H10Z" fill="#E2E8F0" stroke="#334155" stroke-width="2.5" stroke-linejoin="round"/><path d="M28 18V10L36 14L28 18Z" fill="#EF4444" stroke="#334155" stroke-width="2" stroke-linejoin="round"/></svg>`,
];

const CHECK_SVG = (color: string) =>
  `<svg class="w-5 h-5 shrink-0" data-style="color: ${color};" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>`;

const frame = (inner: string, cardClass: string) =>
  `<div class="a4-sage-frame"><div class="a4-white-card ${cardClass}">${inner}</div></div>`;
const heading = (title: string, subtitle: string, size = 'text-[29px]') =>
  `<h2 class="${size} font-extrabold text-neutral-900 tracking-tight mb-1.5">${esc(title)}</h2><div class="text-[13.5px] text-neutral-700 font-medium mb-5">${esc(subtitle)}</div>`;
const nameLine = (key: 'customerName' | 'plannerName', value: string, cls: string) =>
  `<div data-sync="${key}" class="${cls}">${esc(value)}</div>`;

function claimBox(title: string, items: readonly string[], color: string, soft: string, last: boolean) {
  const rows = items
    .map(
      (it) =>
        `<div class="bg-white rounded-xl px-6 py-3 flex items-center gap-3.5 shadow-sm">${CHECK_SVG(color)}<div class="text-[16px] font-medium text-neutral-800 flex-1">${esc(it)}</div></div>`,
    )
    .join('');
  return `<div class="relative flex flex-col items-center ${last ? '' : 'mb-7'} fill-grow">
    <div class="z-10 px-10 py-2.5 rounded-xl text-white font-bold text-[17.5px] tracking-wide shadow-sm text-center min-w-[260px]" data-style="background-color: ${color};">${esc(title)}</div>
    <div class="w-full -mt-5 pt-9 pb-5 px-7 rounded-2xl flex flex-col gap-3 fill-even" data-style="background-color: ${soft};">${rows}</div>
  </div>`;
}

function insurerColumn(title: string, list: readonly Pair[], color: string, soft: string) {
  const rows = list
    .map(
      ([n, p]) =>
        `<div class="flex items-center justify-between py-[5px] text-[12.8px]"><div class="font-medium text-neutral-800 w-[52%]">${esc(n)}</div><div class="font-normal text-neutral-800 text-right flex-1">${esc(p)}</div></div>`,
    )
    .join('');
  return `<div class="border border-neutral-200 rounded-sm overflow-hidden flex flex-col" data-style="background-color: ${soft};">
    <div class="py-2 text-center text-white font-bold text-[15px]" data-style="background-color: ${color};">${esc(title)}</div>
    <div class="divide-y divide-neutral-200/60 px-4 py-1.5 bg-white/80 fill-col">${rows}</div>
  </div>`;
}

function doctorTable(key: DoctorTableKey) {
  let cur: string | null = null;
  let tint = -1;
  const rows = DOCTORS[key]
    .map(([field, name, hospital]) => {
      if (field !== cur) {
        cur = field;
        tint = (tint + 1) % CATEGORY_TINTS.length;
      }
      return `<tr data-style="background-color: ${CATEGORY_TINTS[tint]};"><td class="font-medium">${esc(field)}</td><td>${esc(name)}</td><td>${esc(hospital)}</td></tr>`;
    })
    .join('');
  return `<div class="doc-col"><table class="binder-table doc-table"><thead><tr><th data-style="width:28%">분야</th><th data-style="width:24%">이름</th><th data-style="width:48%">병원</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}

function promiseBlock(n: number, title: string, lines: readonly string[], t: BinderTheme, mb: string) {
  return `<div class="${mb}">
    <div class="flex items-center gap-3 px-4 py-2.5 rounded-full mb-2.5" data-style="background-color: ${t.outer};">
      <span class="w-7 h-7 rounded-full bg-white text-neutral-800 font-bold text-[14.5px] flex items-center justify-center shrink-0 shadow-sm">${n}</span>
      <div class="font-bold text-[16px] text-neutral-800">${esc(title)}</div>
    </div>
    <div class="pl-8 pr-2 divide-y divide-dashed divide-neutral-300 text-[14px] text-neutral-700">${lines.map((l) => `<div class="py-2">${esc(l)}</div>`).join('')}</div>
  </div>`;
}

function renderBody(page: BinderPage, t: BinderTheme, state: BinderState, assets: BinderAssets): string {
  switch (page.type) {
    case 'cover_cert': {
      const img = safeSrc(assets.cover);
      return `<div class="a4-sage-frame" data-style="padding-bottom: 0;"><div class="a4-white-card" data-style="border-bottom-left-radius: 0; border-bottom-right-radius: 0;">
        <div class="pt-[38mm] px-[18mm] text-center flex flex-col items-center">
          <div class="flex items-end justify-center gap-4 mb-6">
            ${nameLine('customerName', state.customerName, 'border-b-[3px] border-neutral-800 text-center font-extrabold text-[38px] leading-tight pb-1 min-w-[200px] text-neutral-900')}
            <span class="font-extrabold text-[44px] leading-none text-neutral-900 pb-1">고객님</span>
          </div>
          <div class="font-extrabold text-[46px] tracking-[0.06em] text-neutral-900 mb-12">보험가입증서</div>
          <div class="text-[16.5px] leading-[1.8] text-neutral-700 font-normal">${esc(page.subtitle1)}<br/>${esc(page.subtitle2)}</div>
        </div>
        ${img ? `<div class="mt-auto w-full"><img src="${img}" alt="" class="w-full h-auto block max-h-[115mm] object-cover object-top" /></div>` : ''}
      </div></div>`;
    }

    case 'claim_docs':
      return frame(
        `<h2 class="text-[30px] font-extrabold text-neutral-900 tracking-tight mb-2.5">${esc(page.title)}</h2>
        <div class="text-[14.5px] leading-[1.6] text-neutral-700 font-medium mb-7">보험금 청구가 필요하실 때<br/>언제든지 저에게 먼저 연락주시면 빠르게 도와드리겠습니다</div>
        ${claimBox(page.box1Title, page.box1Items, t.primary, t.primarySoft, false)}
        ${claimBox(page.box2Title, page.box2Items, t.secondary, t.secondarySoft, true)}`,
        'px-[17mm] py-[16mm]',
      );

    case 'call_centers':
      return frame(
        `<h2 class="text-[29px] font-extrabold text-neutral-900 tracking-tight mb-2">보험사별 고객센터</h2>
        <div class="text-[13.8px] leading-[1.55] text-neutral-700 font-medium mb-5">보험 관련 문의나 사고 발생 시<br/>언제든지 저에게 먼저 연락주시면 빠르게 도와드리겠습니다</div>
        <div class="grid grid-cols-2 gap-5 flex-1 fill-stretch">
          ${insurerColumn('손해보험사', NON_LIFE_INSURERS, t.secondary, t.secondarySoft)}
          ${insurerColumn('생명보험사', LIFE_INSURERS, t.primary, t.primarySoft)}
        </div>`,
        'px-[15mm] py-[14mm] border border-neutral-200',
      );

    case 'doctors_list': {
      const img = safeSrc(assets.doctor);
      return frame(
        `<div class="flex items-start justify-between mb-2.5">
          <div class="pt-1">
            <h2 class="text-[30px] font-extrabold text-neutral-900 tracking-tight mb-1.5">대한민국 명의 LIST</h2>
            <div class="text-[13.5px] leading-[1.5] text-neutral-700 font-medium">분야별로 정리해둔 대한민국 명의 LIST<br/>필요한 순간 언제든지 꺼내어 확인해 보세요 !</div>
          </div>
          ${img ? `<div class="w-[32mm] h-[32mm] shrink-0 mr-1 rounded-full overflow-hidden"><img src="${img}" alt="" class="w-full h-full object-cover" /></div>` : ''}
        </div>
        <div class="doc-grid grid grid-cols-2 gap-3.5 flex-1">${doctorTable(page.leftKey)}${doctorTable(page.rightKey)}</div>`,
        'px-[13mm] py-[11mm]',
      );
    }

    case 'medical_dept_guide':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="fill-col fill-cards-grid">${page.depts
          .map(
            (d) => `<div class="rounded-2xl border border-neutral-200 overflow-hidden bg-white shadow-sm mb-4">
              <div class="py-2 px-5 text-white font-bold text-[16px]" data-style="background-color: ${d.color};">${esc(d.name)}</div>
              <div class="p-4 grid grid-cols-2 gap-x-4 gap-y-2">${d.items
                .map(
                  (s) =>
                    `<div class="flex items-center gap-2 text-[13px] text-neutral-800"><span class="w-1.5 h-1.5 rounded-full shrink-0" data-style="background-color: ${d.color};"></span><span>${esc(s)}</span></div>`,
                )
                .join('')}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'emergency_numbers':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="grid grid-cols-2 gap-4 fill-stretch">${page.groups
          .map(
            (g) => `<div class="rounded-2xl border border-neutral-200 overflow-hidden bg-white shadow-sm flex flex-col">
              <div class="py-2 px-4 text-white font-bold text-[14.5px] text-center" data-style="background-color: ${g.color};">${esc(g.name)}</div>
              <div class="p-3.5 divide-y divide-neutral-100 fill-col">${g.list
                .map(
                  ([n, num]) =>
                    `<div class="py-2 flex items-center justify-between text-[13px]"><span class="font-medium text-neutral-700">${esc(n)}</span><span class="font-extrabold text-neutral-900">${esc(num)}</span></div>`,
                )
                .join('')}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'warning_lights':
      return frame(
        `<div class="flex items-center justify-between mb-4">
          <div>
            <h2 class="text-[28px] font-extrabold text-neutral-900 tracking-tight mb-1">차량 계기판 경고등 종류</h2>
            <div class="text-[13.5px] text-neutral-600 font-medium">안전 운전을 위해 꼭 알아두어야 할 자동차 계기판 경고등 안내입니다</div>
          </div>
          <span class="px-4 py-1.5 rounded-full text-white font-bold text-xs shadow" data-style="background-color: ${page.badgeColor};">${esc(page.badgeText)}</span>
        </div>
        <div class="grid grid-cols-2 gap-2.5 fill-stretch">${page.lights
          .map(
            ([
              icon,
              label,
            ]) => `<div class="flex items-center gap-3 p-2.5 rounded-xl border border-neutral-200 bg-neutral-50/70">
              <span class="w-9 h-9 rounded-lg flex items-center justify-center font-extrabold text-[15px] text-white shrink-0 shadow-sm" data-style="background-color: ${page.badgeColor};">${esc(icon)}</span>
              <span class="text-[12.5px] font-semibold text-neutral-800 leading-tight">${esc(label)}</span>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'accident_steps':
      return frame(
        `<h2 class="text-[30px] font-extrabold text-neutral-900 tracking-tight mb-2">${esc(page.title)}</h2>
        <div class="text-[14px] text-neutral-700 font-medium mb-6">${esc(page.subtitle)}</div>
        <div class="flex flex-col gap-3.5 fill-col">${page.steps
          .map(
            (
              [step, title, desc],
              i,
            ) => `<div class="rounded-2xl border border-neutral-200 p-4 bg-white shadow-sm flex items-start gap-4">
              <div class="px-3.5 py-2 rounded-xl text-white font-extrabold text-[14px] shrink-0 text-center" data-style="background-color: ${i % 2 === 0 ? t.primary : t.secondary};">${esc(step)}</div>
              <div class="flex-1"><div class="font-bold text-[16px] text-neutral-900 mb-1">${esc(title)}</div><div class="text-[13px] leading-[1.55] text-neutral-700">${esc(desc)}</div></div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[16mm] py-[15mm]',
      );

    case 'fire_safety_guide':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="fill-col fill-cards">${page.facilities
          .map(
            (f) => `<div class="rounded-2xl border border-neutral-200 overflow-hidden bg-white shadow-sm mb-4">
              <div class="py-2 px-5 text-white font-bold text-[15.5px]" data-style="background-color: ${f.color};">${esc(f.name)}</div>
              <div class="p-4 space-y-2">${f.steps.map((s) => `<div class="text-[13px] text-neutral-800 leading-[1.5]">${esc(s)}</div>`).join('')}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'multitap_safety':
      return frame(
        `${heading(page.title, page.subtitle)}
        <div class="rounded-2xl p-5 mb-6 text-white shadow-sm" data-style="background-color: ${t.primary};">
          <div class="font-extrabold text-[17px] mb-1.5">⚡ ${esc(page.specTitle)}</div>
          <div class="text-[13.5px] leading-[1.6] opacity-95">${esc(page.specDesc)}</div>
        </div>
        <div class="font-bold text-[16.5px] text-neutral-900 mb-3">🚨 멀티탭 연결 주의 가전제품</div>
        <div class="grid grid-cols-3 gap-3 fill-stretch">${page.appliances
          .map(
            ([
              name,
              note,
              amp,
              watt,
            ]) => `<div class="rounded-xl border border-amber-200 bg-amber-50/50 p-3 flex flex-col justify-between">
              <div class="font-bold text-[14px] text-neutral-900 mb-1">${esc(name)}</div>
              <div class="flex items-baseline gap-1.5 flex-wrap"><span class="font-extrabold text-[19px] text-neutral-900 tracking-tight">${esc(amp)}</span><span class="text-[11px] text-neutral-500 font-medium">${esc(watt)}</span></div>
              <div class="text-[12px] text-rose-700 font-semibold">${esc(note)}</div>
            </div>`,
          )
          .join('')}</div>
        <div class="mt-2.5 text-[11.5px] text-neutral-500 text-center">* 가정용 220V 기준 일반적인 소비전력(A = W ÷ 220)이며, 정확한 값은 제품 명판을 확인하세요</div>`,
        'px-[15mm] py-[15mm]',
      );

    case 'homecare_types':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="flex flex-col gap-3 fill-col">${page.items
          .map(
            (
              [name, desc],
              i,
            ) => `<div class="rounded-xl border border-neutral-200 p-3.5 bg-white shadow-sm flex items-start gap-3.5">
              <span class="px-3 py-1 rounded-lg text-white font-bold text-[13px] shrink-0" data-style="background-color: ${i % 2 === 0 ? t.primary : t.secondary};">${esc(name)}</span>
              <div class="text-[13.2px] text-neutral-800 leading-[1.5] flex-1">${esc(desc)}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'facility_and_steps':
      return frame(
        `<h2 class="text-[28px] font-extrabold text-neutral-900 tracking-tight mb-1.5">${esc(page.title)}</h2>
        <div class="text-[13.2px] text-neutral-700 font-medium mb-4">${esc(page.subtitle)}</div>
        <div class="font-bold text-[16px] text-neutral-900 mb-2">🏥 시설급여 종류</div>
        <div class="grid grid-cols-1 gap-2.5 mb-5 fill-stretch">${page.facilities
          .map(
            ([n, d]) =>
              `<div class="rounded-xl border border-neutral-200 p-3.5 bg-amber-50/50"><div class="font-bold text-[14.5px] text-neutral-900 mb-1">${esc(n)}</div><div class="text-[12.8px] text-neutral-700">${esc(d)}</div></div>`,
          )
          .join('')}</div>
        <div class="font-bold text-[16px] text-neutral-900 mb-2">📋 등급판정 절차</div>
        <div class="flex flex-col gap-2.5 fill-col">${page.steps
          .map(
            ([n, d]) =>
              `<div class="rounded-xl border border-neutral-200 p-3 bg-white flex items-start gap-3"><span class="px-3 py-1 rounded-lg text-white font-bold text-[12.5px] shrink-0" data-style="background-color: ${t.primary};">${esc(n)}</span><div class="text-[12.8px] text-neutral-800 leading-[1.45]">${esc(d)}</div></div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'welfare_equipment':
      return frame(
        `${heading(page.title, page.subtitle, 'text-[27px]')}<div class="fill-table"><table class="binder-table">
          <thead><tr><th data-style="width:12%">구분</th><th data-style="width:7%">번호</th><th data-style="width:17%">품목</th><th data-style="width:40%">설명</th><th data-style="width:12%">사용가능 햇수</th><th data-style="width:12%">급여한도</th></tr></thead>
          <tbody>${page.rows
            .map(
              (r) =>
                `<tr><td class="font-semibold">${esc(r[0])}</td><td>${esc(r[1])}</td><td class="font-bold">${esc(r[2])}</td><td class="text-left px-2">${esc(r[3])}</td><td>${esc(r[4])}</td><td class="font-semibold">${esc(r[5])}</td></tr>`,
            )
            .join('')}</tbody>
        </table></div>`,
        'px-[13mm] py-[14mm]',
      );

    case 'vaccine_schedule':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="flex flex-col gap-3 fill-col">${page.stages
          .map(
            (
              [when, what],
              i,
            ) => `<div class="rounded-xl border border-pink-200 p-3.5 bg-white shadow-sm flex items-center gap-4">
              <div class="w-[42mm] py-2 px-3 rounded-lg text-white font-bold text-[13px] text-center shrink-0" data-style="background-color: ${i % 2 === 0 ? t.primary : t.secondary};">${esc(when)}</div>
              <div class="text-[13.5px] font-medium text-neutral-800 flex-1">${esc(what)}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'baby_growth':
      return frame(
        `<h2 class="text-[28px] font-extrabold text-neutral-900 tracking-tight mb-1">${esc(page.title)}</h2>
        <div class="text-[13px] text-neutral-700 font-medium mb-3.5">${esc(page.subtitle)}</div>
        <div class="flex flex-col gap-2 fill-even">${page.months
          .map(
            ([
              age,
              points,
            ]) => `<div class="rounded-xl border border-pink-200/80 px-3.5 py-3 bg-pink-50/30 flex items-center gap-3.5">
              <div class="w-[22mm] shrink-0 py-1 rounded-full text-white font-bold text-[12.5px] text-center" data-style="background-color: ${t.primary};">${esc(age)}</div>
              <div class="grid grid-cols-2 gap-x-3 gap-y-1.5 flex-1">${points.map((p) => `<div class="text-[12.5px] text-neutral-800">• ${esc(p)}</div>`).join('')}</div>
            </div>`,
          )
          .join('')}</div>
        <div class="mt-2 text-[11.5px] text-neutral-500 text-center">* 발달 시기와 순서는 아기마다 다를 수 있어요, 몇 주에서 몇 달 정도 차이가 나더라도 정상 범위일 수 있습니다</div>`,
        'px-[15mm] py-[12mm]',
      );

    case 'infectious_calendar':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="fill-table"><table class="binder-table">
          <thead><tr><th data-style="width:28%">감염병 명칭</th><th data-style="width:20%">유행 시기</th><th data-style="width:52%">주요 증상</th></tr></thead>
          <tbody>${page.diseases
            .map(
              ([n, when, sym]) =>
                `<tr><td class="font-bold text-left px-3">${esc(n)}</td><td class="font-semibold">${esc(when)}</td><td class="text-left px-3">${esc(sym)}</td></tr>`,
            )
            .join('')}</tbody>
        </table></div>`,
        'px-[15mm] py-[15mm]',
      );

    case 'dental_treatments': {
      // Tailwind 가 찾을 수 있게 클래스 이름을 통째로 적는다.
      const list = (items: readonly Pair[], border: string, name: string) =>
        items
          .map(
            ([n, d]) =>
              `<div class="py-2 border-b ${border} last:border-0"><div class="font-bold text-[14px] ${name}">${esc(n)}</div><div class="text-[12.5px] text-neutral-700">${esc(d)}</div></div>`,
          )
          .join('');
      return frame(
        `${heading(page.title, page.subtitle)}<div class="grid grid-cols-1 gap-4 flex-1">
          <div class="rounded-2xl border border-sky-200 overflow-hidden bg-sky-50/40 flex flex-col">
            <div class="py-2 px-5 text-white font-bold text-[16px]" data-style="background-color: ${t.primary};">보존치료</div>
            <div class="p-4 fill-even">${list(page.conservative, 'border-sky-100', 'text-sky-900')}</div>
          </div>
          <div class="rounded-2xl border border-amber-200 overflow-hidden bg-amber-50/40 flex flex-col">
            <div class="py-2 px-5 text-white font-bold text-[16px]" data-style="background-color: ${t.secondary};">보철치료</div>
            <div class="p-4 fill-even">${list(page.prosthetic, 'border-amber-100', 'text-amber-900')}</div>
          </div>
        </div>`,
        'px-[15mm] py-[14mm]',
      );
    }

    case 'brushing_guide':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="flex flex-col gap-3.5 fill-col">${page.steps
          .map(
            ([n, d]) => `<div class="rounded-2xl border border-sky-200 p-4 bg-white shadow-sm flex items-center gap-4">
              <div class="w-12 py-2 rounded-xl text-white font-extrabold text-[14px] text-center shrink-0" data-style="background-color: ${t.primary};">${esc(n)}</div>
              <div class="text-[14.5px] font-medium text-neutral-800">${esc(d)}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[16mm] py-[15mm]',
      );

    case 'nhis_dental_benefits':
      return frame(
        `${heading(page.title, page.subtitle)}<div class="flex flex-col gap-3.5 fill-col fill-cards">${page.benefits
          .map(
            (
              [title, badge, lines],
              i,
            ) => `<div class="rounded-2xl border border-neutral-200 overflow-hidden bg-white shadow-sm">
              <div class="py-2.5 px-5 text-white flex items-center justify-between" data-style="background-color: ${i % 2 === 0 ? t.primary : t.secondary};">
                <span class="font-bold text-[15px]">${esc(title)}</span><span class="text-xs font-semibold bg-white/20 px-2.5 py-0.5 rounded-full">${esc(badge)}</span>
              </div>
              <div class="p-4 space-y-1.5">${lines.map((l) => `<div class="text-[13px] text-neutral-800">• ${esc(l)}</div>`).join('')}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[15mm] py-[14mm]',
      );

    case 'pet_profile_card': {
      const photo = safeSrc(state.petPhoto);
      return frame(
        `<h2 class="text-[30px] font-extrabold text-neutral-900 tracking-tight mb-1.5">${esc(page.title)}</h2>
        <div class="text-[14px] text-neutral-700 font-medium mb-6">${esc(page.subtitle)}</div>
        <div class="grid grid-cols-3 gap-6 mb-6 items-center">
          <div class="img-replace-wrap col-span-1 h-[55mm] rounded-2xl border-2 border-dashed border-amber-400 bg-amber-50/50 flex flex-col items-center justify-center overflow-hidden" data-img-slot="pet_profile_photo">
            ${photo ? `<img src="${photo}" alt="반려동물 사진" class="w-full h-full object-cover" />` : `<div class="text-4xl mb-2">🐶🐱</div><div class="pet-photo-hint text-xs font-semibold text-amber-800 text-center px-2">클릭하여 사진 넣기</div>`}
          </div>
          <div class="col-span-2 bg-amber-50/30 rounded-2xl p-4 border border-amber-200/60">${page.fields
            .map(
              (f) => `<div class="flex items-center border-b border-amber-200/80 py-2.5 text-[14px]">
                <span class="w-[32mm] font-bold text-neutral-700 shrink-0">${esc(f)}</span>
                <span contenteditable="true" data-pet-field="${esc(f)}" data-ph="${esc(f)} 입력" class="pet-edit font-semibold text-neutral-900 flex-1 min-h-[22px]">${esc(state.petInfo[f] ?? '')}</span>
              </div>`,
            )
            .join('')}</div>
        </div>
        <div class="rounded-2xl border border-neutral-200 p-5 bg-neutral-50/60 flex-1 flex flex-col">
          <div class="font-bold text-[15.5px] text-neutral-900 mb-3">메모</div>
          <div contenteditable="true" data-pet-memo="1" data-ph="특이사항, 알레르기, 병원 정보 등을 자유롭게 적어주세요" class="pet-edit pet-memo">${esc(state.petInfo['memo'] ?? '')}</div>
        </div>`,
        'px-[16mm] py-[15mm]',
      );
    }

    case 'pet_age_table':
      return frame(
        `<div class="flex items-center justify-between mb-3">
          <div><h2 class="text-[28px] font-extrabold text-neutral-900 tracking-tight mb-1">${esc(page.title)}</h2><div class="text-[13px] text-neutral-700 font-medium">${esc(page.subtitle)}</div></div>
          <div class="text-[40px] select-none">${page.animal === 'dog' ? '🐶' : '🐱'}</div>
        </div>
        <div class="fill-table"><table class="binder-table">
          <thead><tr>${page.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${page.rows
            .map(
              (r, i) =>
                `<tr data-style="background-color: ${i % 2 === 0 ? '#FFFFFF' : '#FFFBEB'};">${r.map((c, ci) => `<td class="${ci === 0 ? 'font-bold text-neutral-900' : ''}">${esc(c)}</td>`).join('')}</tr>`,
            )
            .join('')}</tbody>
        </table></div>`,
        'px-[15mm] py-[12mm]',
      );

    case 'promise':
      return frame(
        `<div class="flex items-end gap-3 mb-7 mt-1">
          ${nameLine('customerName', state.customerName, 'border-b-2 border-neutral-800 text-center font-extrabold text-[26px] leading-tight pb-1 min-w-[155px] text-neutral-900')}
          <span class="font-extrabold text-[28px] leading-none text-neutral-900 pb-1">고객님께 약속드립니다</span>
        </div>
        ${promiseBlock(1, page.p1Title, page.p1Lines, t, 'mb-5')}
        ${promiseBlock(2, page.p2Title, page.p2Lines, t, 'mb-5')}
        ${promiseBlock(3, page.p3Title, page.p3Lines, t, 'mb-6')}
        <div class="flex items-center gap-3 px-5 py-2.5 rounded-full text-white mb-5" data-style="background-color: ${t.dark};">
          <svg class="w-5 h-5 text-white shrink-0" fill="none" stroke="currentColor" stroke-width="3" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7"/></svg>
          <div class="font-bold text-[15.5px] tracking-wide">${esc(page.barText)}</div>
        </div>
        <div class="grid grid-cols-4 gap-3 mt-auto pt-1">${page.bottomLabels
          .map(
            (lbl, i) => `<div class="flex flex-col items-center">
              <div class="w-[32mm] h-[25mm] mb-2 flex items-center justify-center">${CHANGE_NOTICE_SVGS[i % CHANGE_NOTICE_SVGS.length]}</div>
              <div class="w-full py-1.5 px-2 rounded-full text-center font-medium text-[13px] text-neutral-800" data-style="background-color: ${t.outer};">${esc(lbl)}</div>
            </div>`,
          )
          .join('')}</div>`,
        'px-[16mm] py-[15mm] flex flex-col',
      );

    case 'expert_intro':
      return `<div class="w-full" data-style="background-color: ${t.outer}; padding: 21mm 22mm 12mm 22mm;">
          <div class="flex items-end gap-3 mb-4">
            ${nameLine('plannerName', state.plannerName, 'border-b-2 border-neutral-800 text-center font-extrabold text-[28px] leading-tight pb-1 min-w-[165px] text-neutral-900')}
            <span class="font-extrabold text-[30px] leading-none text-neutral-900 pb-1">보험 전문가</span>
          </div>
          <div class="text-[16.5px] leading-[1.65] text-neutral-800 font-normal tracking-tight">고객님이 필요한 순간 보장받을 수 있도록 늘 고민하며<br/>초심을 지키는 마음으로 언제나 함께하겠습니다</div>
        </div>
        <div class="flex-1 px-[22mm] pt-[13mm] pb-[8mm] grid grid-cols-2 gap-x-[13mm] gap-y-[10mm] content-start bg-white">${page.cards
          .map((lines, i) => {
            const img = safeSrc(assets.expertCards?.[i]);
            return `<div class="flex flex-col">
              <div class="w-full h-[62mm] rounded-[16px] overflow-hidden shadow-sm mb-3.5 bg-neutral-100">${img ? `<img src="${img}" alt="" class="w-full h-full object-cover" />` : ''}</div>
              <div class="text-[14.2px] leading-[1.55] text-neutral-700 pl-1">${esc(lines[0])}<br/>${esc(lines[1])}<br/><strong class="font-extrabold text-neutral-900">${esc(lines[2])}</strong></div>
            </div>`;
          })
          .join('')}</div>`;

    case 'closing':
      return frame(
        `<div class="flex items-end justify-center gap-3 mb-16">
          ${nameLine('customerName', state.customerName, 'text-center font-extrabold text-[36px] leading-tight pb-1 text-neutral-900')}
          <span class="font-extrabold text-[40px] leading-none text-neutral-900 pb-1">고객님</span>
        </div>
        <div class="text-[22px] leading-[2.0] font-semibold text-neutral-800 tracking-tight">${page.messageLines.map(esc).join('<br/>')}</div>`,
        'px-[22mm] py-[45mm] flex flex-col items-center justify-center text-center',
      );
  }
}

function footer(t: BinderTheme, state: BinderState): string {
  const icon = (d: string) =>
    `<svg class="w-4 h-4 shrink-0" data-style="color: ${t.dark};" fill="currentColor" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  return `<footer class="universal-planner-footer mt-auto" data-style="background-color: ${t.outer};">
    <div class="flex items-center gap-2">${icon('M12 12c2.76 0 5-2.24 5-5s-2.24-5-5-5-5 2.24-5 5 2.24 5 5 5zm0 2c-3.33 0-10 1.67-10 5v3h20v-3c0-3.33-6.67-5-10-5z')}<span class="text-[11px] font-bold text-neutral-600 shrink-0">담당:</span><div data-sync="plannerName" class="sync-planner-name text-[12.5px] font-bold text-neutral-900 min-w-[65px] py-0.5 truncate">${esc(state.plannerName)}</div></div>
    <div class="flex items-center gap-2">${icon('M3 21V7h6V3h6v4h6v14H3zm2-2h2v-2H5v2zm0-4h2v-2H5v2zm0-4h2V9H5v2zm6 8h2v-2h-2v2zm0-4h2v-2h-2v2zm0-4h2V9h-2v2zm0-4h2V5h-2v2zm6 12h2v-2h-2v2zm0-4h2v-2h-2v2zm0-4h2V9h-2v2z')}<span class="text-[11px] font-bold text-neutral-600 shrink-0">소속:</span><div data-sync="companyName" class="sync-company-name text-[12.5px] font-semibold text-neutral-800 py-0.5 whitespace-nowrap">${esc(state.companyName)}</div></div>
    <div class="flex items-center justify-center gap-2">${icon('M6.62 10.79a15.05 15.05 0 006.59 6.59l2.2-2.2a1 1 0 011.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 011 1V20a1 1 0 01-1 1C10.61 21 3 13.39 3 4a1 1 0 011-1h3.5a1 1 0 011 1c0 1.25.2 2.46.57 3.58a1 1 0 01-.25 1.01l-2.2 2.2z')}<div data-sync="phone" class="sync-phone-number text-[12.5px] font-semibold text-neutral-800 min-w-[85px] py-0.5 truncate">${esc(state.phone)}</div></div>
    <div class="flex items-center justify-end gap-2">${icon('M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z')}<div data-sync="faxOrEmail" class="sync-fax-email text-[12.5px] font-semibold text-neutral-800 min-w-[85px] py-0.5 truncate">${esc(state.faxOrEmail)}</div></div>
  </footer>`;
}

/** 템플릿 색을 CSS 변수로. 페이지들을 감싸는 요소의 style 에 넣는다. */
export function binderThemeStyle(state: Pick<BinderState, 'template'>): string {
  const t = BINDER_TEMPLATES[state.template].theme;
  return `--theme-outer:${t.outer};--theme-primary:${t.primary};--theme-primary-soft:${t.primarySoft};--theme-secondary:${t.secondary};--theme-secondary-soft:${t.secondarySoft};--theme-dark:${t.dark}`;
}

export function renderBinderPage(state: BinderState, index: number, opts: BinderRenderOptions = {}): string {
  const page = binderPages(state)[index];
  if (!page) throw new RangeError(`페이지 ${index} 없음 (${state.template})`);
  const t = BINDER_TEMPLATES[state.template].theme;
  const excluded = state.excludedPages.includes(index);
  const bar =
    opts.controls === false
      ? ''
      : `<div class="page-floating-bar no-print absolute top-3 right-3 z-30 flex items-center gap-1.5 bg-slate-900/85 text-white px-2.5 py-1 rounded-full text-[11px] shadow">
          <span class="font-bold text-emerald-400">${index + 1}P</span><span class="text-slate-300">${esc(page.title)}</span>
          <button type="button" data-toggle-exclude="${index}" class="ml-1.5 px-2 py-0.5 rounded-full font-semibold ${excluded ? 'bg-rose-600 text-white' : 'bg-slate-700 text-slate-200 hover:bg-slate-600'}">${excluded ? '인쇄 제외됨 (클릭시 포함)' : '인쇄 포함'}</button>
        </div>`;
  return `<section class="a4-page${excluded ? ' page-excluded' : ''}" data-page="${index + 1}">${bar}${renderBody(page, t, state, opts.assets ?? {})}${footer(t, state)}</section>`;
}

/** 템플릿의 모든 페이지. controls:false 면 인쇄 제외 페이지는 빼고 그린다. */
export function renderBinder(state: BinderState, opts: BinderRenderOptions = {}): string {
  return binderPages(state)
    .map((_, i) => i)
    .filter((i) => opts.controls !== false || !state.excludedPages.includes(i))
    .map((i) => renderBinderPage(state, i, opts))
    .join('');
}
