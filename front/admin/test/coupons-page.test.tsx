// @vitest-environment jsdom
// 쿠폰 지급 화면: 이메일로 찾고, 사람 몫·공용분에 넣는다(지점장만 공용분 버튼)
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CouponsPage } from '../src/features/coupons';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const T = '00000000-0000-4000-8000-0000000000c1';
const BOSS = '00000000-0000-4000-8000-0000000000d1';

describe('쿠폰 지급', () => {
  it('찾은 지점장의 공용분에 넣고 다시 읽는다', async () => {
    let pool = 0;
    const posts: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (init.method === 'POST') {
          const b = JSON.parse(String(init.body)) as { quantity: number };
          posts.push(b);
          pool += b.quantity;
          return new Response(JSON.stringify({ balance: pool }));
        }
        expect(url).toContain('/v1/coupons/accounts?email=boss%40example.com');
        return new Response(
          JSON.stringify({
            items: [
              { tenantId: T, tenantName: '가나 지점', tenantKind: 'solo', userId: BOSS, userName: '지점장', role: 'owner', userBalance: 0, poolBalance: pool },
            ],
          }),
        );
      }),
    );
    render(<CouponsPage />);
    fireEvent.change(screen.getByLabelText(/^이메일/), { target: { value: 'boss@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByText('가나 지점')).toBeTruthy();
    const toPool = screen.getByRole('button', { name: '공용분에 넣기' }) as HTMLButtonElement;
    expect(toPool.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/^가나 지점 장수/), { target: { value: '50' } });
    fireEvent.click(toPool);
    expect(await screen.findByText('가나 지점 공용분에 50장을 넣었습니다.')).toBeTruthy();
    expect(posts).toEqual([{ tenantId: T, userId: null, quantity: 50 }]);
    await waitFor(() => expect(screen.getByText(/^50장/)).toBeTruthy());
  });

  it('설계사에게는 공용분 버튼이 없다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            items: [{ tenantId: T, tenantName: '가나 지점', tenantKind: 'solo', userId: BOSS, userName: '김설계', role: 'planner', userBalance: 1, poolBalance: 0 }],
          }),
        ),
      ),
    );
    render(<CouponsPage />);
    fireEvent.change(screen.getByLabelText(/^이메일/), { target: { value: 'pl@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: '찾기' }));
    expect(await screen.findByRole('button', { name: '김설계에게 주기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '공용분에 넣기' })).toBeNull();
  });
});
