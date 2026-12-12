// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { ME, T1, fakeApi, renderApp, signedIn } from './app-harness';
import { paidText, perCoupon } from '../src/features/coupons/model/bundles';

// 쿠폰 개인 구매(/coupons, 구독 결제 /billing 과 따로): 묶음 고르기 → 결제(토스 전에는 개발·스테이징 시험 결제) → 완료
afterEach(cleanup);
type Role = 'owner' | 'planner' | 'assistant';
const as = (role: Role) => signedIn(ME(T1, [{ tenantId: T1, tenantName: '지점', kind: 'org', role }]));
const BUNDLES = [
  { id: 'c10', name: '쿠폰 10장', quantity: 10, priceKrw: 9900 },
  { id: 'c30', name: '쿠폰 30장', quantity: 30, priceKrw: 27000 },
];

function api(payment: 'test' | 'unavailable') {
  let balance = 2;
  const orders: unknown[] = [];
  return fakeApi({
    'GET /v1/me/features': () => [200, { features: {} }],
    'GET /v1/coupons/bundles': () => [200, { items: BUNDLES, payment }],
    'GET /v1/coupons': () => [200, { balance, reserved: 0, pool: null, members: null, testCharge: payment === 'test' }],
    'GET /v1/coupons/orders': () => [200, { items: orders }],
    'POST /v1/coupons/purchase': (b) => {
      const x = BUNDLES.find((y) => y.id === (b as { bundleId: string }).bundleId)!;
      balance += x.quantity;
      orders.push({ id: 'o1', bundleName: x.name, quantity: x.quantity, amountKrw: x.priceKrw, payment: 'test', paidAt: '2026-12-12T01:05:00Z' });
      return [200, { orderId: 'o1', balance }];
    },
  });
}

describe('쿠폰 구매 model', () => {
  it('1장 값은 원 미만 버림, 결제 시각은 한국 시각', () => {
    expect(perCoupon(9900, 10)).toBe(990);
    expect(perCoupon(10000, 3)).toBe(3333);
    expect(paidText('2026-12-12T16:05:00Z')).toBe('2026.12.13 01:05');
  });
});

describe('/coupons', () => {
  it('설계사: 묶음 고르기 → 시험 결제 → 완료(내 쿠폰이 늘어난다)', async () => {
    as('planner');
    const f = api('test');
    renderApp('/coupons');
    expect(await screen.findByText(/시험 결제입니다/)).toBeTruthy();
    expect(await screen.findByText('지금 내 쿠폰 2장')).toBeTruthy();
    fireEvent.click(await screen.findByRole('radio', { name: /쿠폰 30장/ }));
    fireEvent.click(screen.getByRole('button', { name: '27,000원 결제하기' }));
    expect(await screen.findByRole('heading', { name: '구매 완료' })).toBeTruthy();
    expect(screen.getByText(/지금 내 쿠폰은 32장/)).toBeTruthy();
    expect(screen.getByText('27,000원(부가세 포함)')).toBeTruthy();
    expect(f.calls.find((c) => c.key === 'POST /v1/coupons/purchase')?.body).toEqual({ bundleId: 'c30' });
  });

  it('결제가 열리지 않은 서버(운영)는 살 수 없다', async () => {
    as('owner');
    api('unavailable');
    renderApp('/coupons');
    expect(await screen.findByText(/결제 준비 중입니다/)).toBeTruthy();
    await screen.findByRole('radio', { name: /쿠폰 10장/ });
    expect(screen.getByRole('button', { name: '9,900원 결제하기' }).hasAttribute('disabled')).toBe(true);
  });

  it('보조는 쿠폰을 가질 수 없어 살 수 없다', async () => {
    as('assistant');
    api('test');
    renderApp('/coupons');
    expect(await screen.findByText('쿠폰은 대표·관리자·팀장·설계사가 살 수 있습니다.')).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: '9,900원 결제하기' }).hasAttribute('disabled')).toBe(true),
    );
  });

  it('바로 들어온 완료 화면은 구매 화면으로', async () => {
    as('owner');
    api('test');
    renderApp('/coupons/complete');
    expect(await screen.findByRole('heading', { name: '쿠폰 구매' })).toBeTruthy();
  });
});
