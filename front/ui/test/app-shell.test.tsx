// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppShell, navItems, visibleNavItems, type RenderLink } from '../src/templates/app-shell';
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

const shell = (role: string, w = 1280) => {
  setWidth(w);
  return render(
    <AppShell
      items={navItems}
      role={role}
      activeHref="/customers/1"
      renderLink={renderLink}
      userName="데모 설계사"
      orgName="inzent"
      logoutSlot={<button type="button">로그아웃</button>}
    >
      <PageHeader title="고객" description="설명" actions={<button type="button">등록</button>} />
    </AppShell>,
  );
};

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('AppShell', () => {
  it('역할별로 메뉴를 거른다', () => {
    const items = [
      ...navItems,
      { ...navItems[0]!, key: 'owner_only', label: '대표 전용', href: '/owner', group: 'admin' as const, roles: ['owner'] },
    ];
    expect(visibleNavItems(items, 'agent').some((i) => i.key === 'owner_only')).toBe(false);
    expect(visibleNavItems(items, 'owner').some((i) => i.key === 'owner_only')).toBe(true);
    setWidth(1280);
    render(
      <AppShell
        items={items}
        role="agent"
        activeHref="/customers/1"
        renderLink={renderLink}
        userName="데모 설계사"
        orgName="inzent"
        logoutSlot={<button type="button">로그아웃</button>}
      >
        <PageHeader title="고객" />
      </AppShell>,
    );
    expect(screen.queryByText('대표 전용')).toBeNull();
    expect(screen.getByRole('link', { name: '관리' })).toBeTruthy();
  });
  it('주입한 링크 렌더러로 링크를 그리고 활성 항목에 aria-current 를 준다', () => {
    shell('owner');
    const link = screen.getByRole('link', { name: /고객/ });
    expect(link.getAttribute('data-custom')).toBe('1');
    expect(link.getAttribute('href')).toBe('/customers');
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: /청구/ }).getAttribute('aria-current')).toBeNull();
  });
  it('모바일에서는 메뉴 버튼으로 Sheet 를 연다', () => {
    shell('owner', 400);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '메뉴 열기' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('a[href="/customers"]')).not.toBeNull();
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
  it('넓은 화면에는 하단 탭이 없다', () => {
    shell('owner');
    expect(screen.queryByRole('navigation', { name: '하단 메뉴' })).toBeNull();
  });
  it('접힘 상태를 localStorage 에 저장한다', () => {
    shell('owner');
    fireEvent.click(screen.getByRole('button', { name: '사이드바 접기/펼치기' }));
    expect(Object.values(window.localStorage)).toContain('false');
  });
  it('접으면 로고는 표지(IZ)로, 메뉴는 아이콘만 남고 이름은 접근 이름·풍선으로 둔다', () => {
    shell('owner');
    expect(screen.getByText('INZENT')).toBeTruthy();
    expect(screen.getByText('업무')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '사이드바 접기/펼치기' }));
    expect(screen.getByRole('img', { name: 'INZENT' }).textContent).toBe('IZ');
    expect(screen.queryByText('업무')).toBeNull();
    const link = screen.getByRole('link', { name: '고객' });
    expect(link.closest('li')?.getAttribute('data-tip')).toBe('고객');
  });
  it('프로필을 누르면 메뉴(로그아웃 등)가 열리고 Esc 로 닫힌다', () => {
    shell('owner');
    const profile = screen.getByRole('button', { name: /데모 설계사/ });
    const menu = screen.getByRole('button', { name: '로그아웃', hidden: true }).parentElement!;
    expect(menu.hidden).toBe(true);
    fireEvent.click(profile);
    expect(profile.getAttribute('aria-expanded')).toBe('true');
    expect(menu.hidden).toBe(false);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.hidden).toBe(true);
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
  it('제목이 없으면 머리줄 없이 내용만, headingLevel 3 은 h3', () => {
    const { container } = render(<Panel as="div">내용만</Panel>);
    expect(container.querySelector('h2,h3')).toBeNull();
    render(<Panel title="하위" headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3, name: '하위' })).toBeTruthy();
  });
});
