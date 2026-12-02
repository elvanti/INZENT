// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppShell, navItems, visibleNavItems, type RenderLink } from '../src/templates/app-shell';
import { PageHeader } from '../src/molecules/page-header';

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
    expect(visibleNavItems(navItems, 'agent').some((i) => i.key === 'org')).toBe(false);
    expect(visibleNavItems(navItems, 'owner').some((i) => i.key === 'org')).toBe(true);
    shell('agent');
    expect(screen.queryByText('조직')).toBeNull();
    expect(screen.getByText('보안')).toBeTruthy();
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
  it('접힘 상태를 localStorage 에 저장한다', () => {
    shell('owner');
    fireEvent.click(screen.getByRole('button', { name: '사이드바 접기/펼치기' }));
    expect(Object.values(window.localStorage)).toContain('false');
  });
  it('PageHeader 는 제목·설명·액션을 그린다', () => {
    shell('owner');
    expect(screen.getByRole('heading', { level: 1, name: '고객' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '등록' })).toBeTruthy();
  });
});
