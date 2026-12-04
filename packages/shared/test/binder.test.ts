import { describe, expect, it } from 'vitest';
import {
  BINDER_COMPANY,
  BINDER_TEMPLATES,
  BINDER_TEMPLATE_KEYS,
  createBinderState,
  parseBinderState,
  printablePageIndexes,
  renderBinder,
  renderBinderPage,
  selectTemplate,
  togglePageExcluded,
} from '../src/binder/index.js';

describe('binder 템플릿', () => {
  it('원본과 같은 8종·페이지 수', () => {
    const counts = Object.fromEntries(BINDER_TEMPLATE_KEYS.map((k) => [k, BINDER_TEMPLATES[k].pages.length]));
    expect(counts).toEqual({ family: 9, summer: 8, driver: 9, fire: 9, homecare: 10, fetus: 9, dental: 9, pet: 9 });
  });

  it('모든 템플릿의 모든 페이지가 그려진다', () => {
    for (const template of BINDER_TEMPLATE_KEYS) {
      const html = renderBinder({ ...createBinderState(template), petInfo: { 이름: '초코', memo: '알레르기' } });
      expect(html.match(/<section class="a4-page/g)).toHaveLength(BINDER_TEMPLATES[template].pages.length);
      expect(html).not.toContain('undefined');
      // CSP(style-src 'self')가 막는 인라인 style 속성은 쓰지 않는다(화면이 data-style 을 CSSOM 으로 적용)
      expect(html).not.toMatch(/\sstyle="/);
    }
  });

  it('기본 소속은 INZENT', () => {
    expect(BINDER_COMPANY).toBe('INZENT');
    expect(renderBinderPage(createBinderState(), 0)).toContain('>INZENT</div>');
  });
});

describe('binder 상태', () => {
  it('입력값을 이스케이프한다', () => {
    const state = { ...createBinderState(), customerName: '<img src=x onerror=alert(1)>' };
    const html = renderBinderPage(state, 0);
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('저장값에서 틀린 칸만 버린다', () => {
    const s = parseBinderState(
      JSON.stringify({ template: 'nope', customerName: '홍길동', excludedPages: 'x', petPhoto: 'javascript:alert(1)', petInfo: { 이름: '초코' } }),
    );
    expect(s).toEqual({ ...createBinderState(), customerName: '홍길동', petInfo: { 이름: '초코' } });
    expect(parseBinderState('{깨진')).toEqual(createBinderState());
    expect(parseBinderState(null)).toEqual(createBinderState());
  });

  it('소속은 입력값을 쓰고, 예전 저장값엔 기본값을 채운다', () => {
    expect(parseBinderState('{"customerName":"홍길동"}').companyName).toBe(BINDER_COMPANY);
    const html = renderBinderPage({ ...createBinderState(), companyName: '한빛지사 <b>' }, 0);
    expect(html).toContain('data-sync="companyName" class="sync-company-name text-[12.5px] font-semibold text-neutral-800 py-0.5 whitespace-nowrap">한빛지사 &lt;b&gt;</div>');
  });

  it('인쇄 제외와 템플릿 변경', () => {
    let s = togglePageExcluded(createBinderState(), 3);
    s = togglePageExcluded(s, 1);
    expect(s.excludedPages).toEqual([1, 3]);
    expect(printablePageIndexes(s)).toEqual([0, 2, 4, 5, 6, 7, 8]);
    expect(renderBinder(s, { controls: false }).match(/<section/g)).toHaveLength(7);
    expect(togglePageExcluded(s, 3).excludedPages).toEqual([1]);
    expect(selectTemplate(s, 'pet').excludedPages).toEqual([]);
  });

  it('사진 주소는 안전한 것만 넣는다', () => {
    const state = createBinderState();
    expect(renderBinderPage(state, 0, { assets: { cover: 'javascript:alert(1)' } })).not.toContain('javascript:');
    expect(renderBinderPage(state, 0, { assets: { cover: '/img/cover.jpg' } })).toContain('src="/img/cover.jpg"');
  });
});
