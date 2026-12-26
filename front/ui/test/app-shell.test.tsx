// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppShell, navItems, visibleNavItems, type RenderLink } from '../src/templates/app-shell';
import { isActiveGroup, isActiveHref } from '../src/templates/app-shell/nav';
import { PageHeader } from '../src/molecules/page-header';
import { Panel } from '../src/molecules/panel';

const renderLink: RenderLink = ({ href, children, ...rest }) => (
  <a href={href} data-custom="1" {...rest}>
    {children}
  </a>
);

function setWidth(w: number) {
  Object.defineProperty(window, 'innerWidth', { value: w, configurable: true });
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
}

const shell = (role: string, w = 1280, activeHref = '/customers/1') => {
  setWidth(w);
  return render(
    <AppShell
      items={navItems}
      role={role}
      activeHref={activeHref}
      renderLink={renderLink}
      userName="데모 설계사"
      orgName="김설계 사무소 · 설계사"
      logoutSlot={<button type="button">로그아웃</button>}
    >
      <PageHeader title="고객" description="설명" actions={<button type="button">등록</button>} />
    </AppShell>,
  );
};
const group = (name: string) => screen.getByRole('button', { name });
const toggle = () => fireEvent.click(screen.getByRole('button', { name: '사이드바 접기/펼치기' }));

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('메뉴 데이터', () => {
  it('역할로 메뉴와 묶음의 하위 메뉴를 거르고, 남은 하위 메뉴가 없는 묶음은 뺀다', () => {
    const items = [
      ...navItems,
      { ...navItems[0]!, key: 'owner_only', label: '대표 전용', href: '/owner', roles: ['owner'] },
      {
        ...navItems[0]!,
        key: 'empty_group',
        label: '빈 묶음',
        href: '/empty',
        group: 'admin' as const,
        children: [{ key: 'x', label: '대표만', href: '/x', icon: navItems[0]!.icon, roles: ['owner'] }],
      },
    ];
    expect(visibleNavItems(items, 'agent').some((i) => i.key === 'owner_only')).toBe(false);
    expect(visibleNavItems(items, 'owner').some((i) => i.key === 'owner_only')).toBe(true);
    expect(visibleNavItems(items, 'agent').some((i) => i.key === 'empty_group')).toBe(false);
    const manage = (role: string) => visibleNavItems(navItems, role).find((i) => i.key === 'manage')!.children!;
    // 설계사는 구독 결제가 없고, 보조자는 쿠폰 구매도 없다(관리 허브와 같은 제한)
    expect(manage('planner').map((c) => c.label)).toEqual(['조직', '쿠폰 구매', '보안']);
    expect(manage('assistant').map((c) => c.label)).toEqual(['조직', '보안']);
    expect(manage('owner').map((c) => c.label)).toEqual(['조직', '구독 결제', '쿠폰 구매', '보안']);
  });
  it('쿼리가 있는 메뉴(내 페이지 탭)는 똑같을 때만, 나머지는 같은 경로이거나 그 하위면 켠다', () => {
    expect(isActiveHref('/my?tab=schedule', '/my?tab=schedule')).toBe(true);
    expect(isActiveHref('/my?tab=schedule', '/my?tab=consultations')).toBe(false);
    expect(isActiveHref('/customers', '/customers/1?tab=policies')).toBe(true);
    expect(isActiveHref('/', '/customers')).toBe(false);
    const tools = navItems.find((i) => i.key === 'tools')!;
    expect(isActiveGroup(tools, '/tools')).toBe(true);
    expect(isActiveGroup(tools, '/insurers')).toBe(true);
    expect(isActiveGroup(tools, '/tools/disclosure')).toBe(true);
    expect(isActiveGroup(tools, '/manage')).toBe(false);
  });
});

describe('AppShell', () => {
  it('주입한 링크 렌더러로 링크를 그리고 활성 항목에 aria-current 를 준다', () => {
    shell('owner');
    const link = screen.getByRole('link', { name: '고객' });
    expect(link.getAttribute('data-custom')).toBe('1');
    expect(link.getAttribute('href')).toBe('/customers');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: '청구서' }).getAttribute('aria-current')).toBeNull();
  });
  it('위쪽은 바로 가는 메뉴(홈~실적), 구분선 아래는 도구·관리 묶음 단추', () => {
    shell('owner');
    const nav = screen.getByRole('navigation', { name: '주 메뉴' });
    expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/',
      '/customers',
      '/claims',
      '/my?tab=consultations',
      '/my?tab=schedule',
      '/my?tab=performance',
    ]);
    expect(nav.querySelector('hr')).not.toBeNull();
    expect(group('도구').getAttribute('aria-expanded')).toBe('false');
    expect(group('관리').getAttribute('aria-expanded')).toBe('false');
  });
  it('펼친 상태: 묶음을 누르면 하위 목록이 열리고, 한 번에 하나만 열린다', () => {
    shell('owner');
    fireEvent.click(group('도구'));
    expect(group('도구').getAttribute('aria-expanded')).toBe('true');
    const tools = screen.getByRole('list', { name: '도구' });
    expect([...tools.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      '실손 계산기',
      '단리 계산기',
      '질병코드 검색',
      '약 검색',
      '병원 찾기',
      '약국 찾기',
      '간병인 찾기',
      '보험사 목록',
    ]);
    fireEvent.click(group('관리'));
    expect(group('도구').getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: '도구' })).toBeNull();
    expect(screen.getByRole('link', { name: '보안' }).getAttribute('href')).toBe('/security');
    // 다시 누르면 닫힌다
    fireEvent.click(group('관리'));
    expect(screen.queryByRole('link', { name: '보안' })).toBeNull();
  });
  it('지금 화면이 든 묶음은 처음부터 열려 있고 그 하위 메뉴가 켜진다', () => {
    shell('owner', 1280, '/tools/drug');
    expect(group('도구').getAttribute('aria-expanded')).toBe('true');
    expect(group('도구').hasAttribute('data-active')).toBe(true);
    expect(screen.getByRole('link', { name: '약 검색' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: '병원 찾기' }).getAttribute('aria-current')).toBeNull();
  });
  it('내 페이지 탭 메뉴는 그 탭일 때만 켜진다', () => {
    shell('owner', 1280, '/my?tab=schedule');
    expect(screen.getByRole('link', { name: '일정' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: '상담 기록' }).getAttribute('aria-current')).toBeNull();
  });
  it('모바일에서는 메뉴 버튼으로 Sheet 를 열고, 시트 안에서도 묶음을 연다', () => {
    shell('owner', 400);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '메뉴 열기' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('a[href="/customers"]')).not.toBeNull();
    fireEvent.click(group('도구'));
    expect(dialog.querySelector('a[href="/tools/indemnity"]')).not.toBeNull();
  });
  it('모바일 하단 탭: 홈·고객·청구 링크 + 더보기는 Sheet 를 연다', () => {
    shell('owner', 400);
    const bar = screen.getByRole('navigation', { name: '하단 메뉴' });
    const links = [...bar.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.getAttribute('aria-current')]);
    expect(links).toEqual([
      ['/', null],
      ['/customers', 'page'],
      ['/claims', null],
    ]);
    fireEvent.click(screen.getByRole('button', { name: '더보기' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
  it('넓은 화면에는 하단 탭·맨 위 줄이 없다', () => {
    shell('owner');
    expect(screen.queryByRole('navigation', { name: '하단 메뉴' })).toBeNull();
    expect(screen.queryByRole('button', { name: '메뉴 열기' })).toBeNull();
  });
  it('접힘 상태를 localStorage 에 저장한다', () => {
    shell('owner');
    toggle();
    expect(Object.values(window.localStorage)).toContain('false');
  });
  it('접으면 로고 표지만, 메뉴는 아이콘만 남고 이름은 접근 이름·풍선으로 둔다', () => {
    shell('owner');
    expect(screen.getByRole('img', { name: 'YUZU' }).textContent).toBe('yyuzu.');
    expect(screen.getByText('김설계 사무소 · 설계사')).toBeTruthy();
    toggle();
    expect(screen.getByRole('img', { name: 'YUZU' }).textContent).toBe('y');
    expect(screen.queryByText('김설계 사무소 · 설계사')).toBeNull();
    const link = screen.getByRole('link', { name: '고객' });
    expect(link.closest('li')?.getAttribute('data-tip')).toBe('고객');
    expect(group('도구').closest('li')?.getAttribute('data-tip')).toBe('도구');
  });
  it('접힌 상태: 묶음을 누르면 오른쪽 펼침 메뉴가 열리고, Esc·바깥 누르기로 닫힌다', () => {
    shell('owner');
    toggle();
    fireEvent.click(group('도구'));
    expect(group('도구').getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByText('도구', { selector: 'p' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '실손 계산기' }).getAttribute('href')).toBe('/tools/indemnity');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('link', { name: '실손 계산기' })).toBeNull();
    fireEvent.click(group('관리'));
    expect(screen.getByRole('link', { name: '보안' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('link', { name: '보안' })).toBeNull();
    // 펼치면 펼침 메뉴는 남지 않는다
    fireEvent.click(group('도구'));
    toggle();
    expect(screen.queryByText('도구', { selector: 'p' })).toBeNull();
  });
  it('사이드바 아래 프로필을 누르면 메뉴(로그아웃 등)가 열리고 Esc 로 닫힌다', () => {
    shell('owner');
    const profile = screen.getByRole('button', { name: /데모 설계사/ });
    expect(profile.closest('aside')).not.toBeNull();
    const menu = screen.getByRole('button', { name: '로그아웃', hidden: true }).parentElement!;
    expect(menu.hidden).toBe(true);
    fireEvent.click(profile);
    expect(profile.getAttribute('aria-expanded')).toBe('true');
    expect(menu.hidden).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.hidden).toBe(true);
  });
  it('휴대폰은 맨 위 줄의 프로필을 누르면 같은 메뉴가 열린다', () => {
    shell('owner', 400);
    const profile = screen.getByRole('button', { name: /데모 설계사/ });
    expect(profile.closest('header')).not.toBeNull();
    fireEvent.click(profile);
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeTruthy();
  });
  it('PageHeader 는 제목·설명·액션을 그린다', () => {
    shell('owner');
    expect(screen.getByRole('heading', { level: 1, name: '고객' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '등록' })).toBeTruthy();
  });
});

describe('Panel', () => {
  it('제목·액션 머리줄을 그리고 넘긴 속성을 section 에 둔다', () => {
    render(
      <Panel title="구성원" actions={<button type="button">초대</button>} aria-label="구성원 패널">
        내용
      </Panel>,
    );
    const region = screen.getByRole('region', { name: '구성원 패널' });
    expect(region.tagName).toBe('SECTION');
    expect(screen.getByRole('heading', { level: 2, name: '구성원' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '초대' })).toBeTruthy();
  });
  it('제목이 있는 section 은 그 제목으로 이름 붙는다', () => {
    render(<Panel title="2단계 인증">내용</Panel>);
    expect(screen.getByRole('region', { name: '2단계 인증' })).toBeTruthy();
  });
  it('count 는 제목 뒤에 붙어 같이 읽히고, variant="dashboard" 는 data-variant 로 둔다(시안 08 고객 상세 카드)', () => {
    render(
      <Panel title="가입내역" count="4건" variant="dashboard">
        내용
      </Panel>,
    );
    const region = screen.getByRole('region', { name: /^가입내역\s*4건$/ });
    expect(region.getAttribute('data-variant')).toBe('dashboard');
  });
  it('제목이 없으면 머리줄 없이 내용만, headingLevel 3 은 h3', () => {
    const { container } = render(<Panel as="div">내용만</Panel>);
    expect(container.querySelector('h2,h3')).toBeNull();
    render(<Panel title="하위" headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3, name: '하위' })).toBeTruthy();
  });
});
