// @vitest-environment jsdom
import './setup';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LinkShare, isMobileBrowser } from '../src/molecules/link-share';

afterEach(cleanup);

// 2026-12-15 사용자 요청: 카카오톡으로 바로 보낸다(카카오 공유), PC에서는 Windows 공유 창을 띄우지 않는다
describe('LinkShare', () => {
  it('카카오 공유를 열었으면 공유 창·복사로 넘어가지 않는다', async () => {
    const sendKakao = vi.fn().mockResolvedValue(true);
    const share = vi.fn();
    Object.defineProperty(navigator, 'share', { value: share, configurable: true });
    render(<LinkShare link="https://x.test/l" message="안내" title="t" sendKakao={sendKakao} />);
    fireEvent.click(screen.getByRole('button', { name: '카카오톡으로 보내기' }));
    expect((await screen.findByRole('status')).textContent).toContain('카카오톡에서 고객을 골라');
    expect(sendKakao).toHaveBeenCalledTimes(1);
    expect(share).not.toHaveBeenCalled();
    delete (navigator as { share?: unknown }).share;
  });

  it('카카오 공유를 쓸 수 없으면(false·오류) 복사로 넘어간다', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    render(
      <LinkShare link="https://x.test/l" message="안내" title="t" sendKakao={() => Promise.reject(new Error('x'))} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '카카오톡으로 보내기' }));
    expect((await screen.findByRole('status')).textContent).toContain('붙여 넣어');
    expect(writeText).toHaveBeenCalledWith('안내');
  });

  it('휴대폰 판별: userAgentData 가 있으면 그것을, 없으면 UA 를 본다', () => {
    const nav = (o: object) => o as Navigator;
    expect(isMobileBrowser(nav({ userAgentData: { mobile: false }, userAgent: 'Android' }))).toBe(false);
    expect(isMobileBrowser(nav({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140' }))).toBe(false);
    expect(isMobileBrowser(nav({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }))).toBe(true);
  });
});
