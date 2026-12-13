// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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

  it('판매 중인 상품이 없으면 불러오는 중이 아니라 없다고 보인다', async () => {
    as('planner');
    fakeApi({
      'GET /v1/me/features': () => [200, { features: {} }],
      'GET /v1/coupons/bundles': () => [200, { items: [], payment: 'test' }],
      'GET /v1/coupons': () => [200, { balance: 0, reserved: 0, pool: null, members: null, testCharge: false }],
      'GET /v1/coupons/orders': () => [200, { items: [] }],
    });
    renderApp('/coupons');
    expect(await screen.findByText('판매 중인 상품이 없습니다.')).toBeTruthy();
    expect(screen.queryByText('불러오는 중…')).toBeNull();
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

  it('개발자 계정(서버가 devSend 를 알려 줄 때)만 다른 계정에 쿠폰을 보낸다', async () => {
    as('owner');
    const f = fakeApi({
      'GET /v1/me/features': () => [200, { features: {} }],
      'GET /v1/coupons/bundles': () => [200, { items: BUNDLES, payment: 'test' }],
      'GET /v1/coupons': () => [200, { balance: 0, reserved: 0, pool: null, members: null, testCharge: true, devSend: true }],
      'GET /v1/coupons/orders': () => [200, { items: [] }],
      'GET /v1/coupons/dev/targets?email=pa%40x.com': () => [
        200,
        {
          items: [
            {
              tenantId: T1,
              tenantName: '지점',
              tenantKind: 'org',
              userId: '00000000-0000-4000-8000-0000000000a3',
              userName: '박설계',
              role: 'planner',
              balance: 0,
            },
          ],
        },
      ],
      'POST /v1/coupons/dev/send': () => [200, { balance: 5 }],
    });
    renderApp('/coupons');
    const panel = await screen.findByRole('region', { name: '쿠폰 보내기(개발자)' });
    fireEvent.change(within(panel).getByLabelText('받을 계정 이메일'), { target: { value: 'pa@x.com' } });
    fireEvent.click(within(panel).getByRole('button', { name: '찾기' }));
    expect(await within(panel).findByRole('radio', { name: /박설계 · 지점\(조직\) · 설계사 · 지금 0장/ })).toBeTruthy();
    fireEvent.change(within(panel).getByLabelText('장수'), { target: { value: '5' } });
    fireEvent.click(within(panel).getByRole('button', { name: '보내기' }));
    await waitFor(() =>
      expect(f.calls.find((c) => c.key === 'POST /v1/coupons/dev/send')?.body).toEqual({
        tenantId: T1,
        userId: '00000000-0000-4000-8000-0000000000a3',
        quantity: 5,
      }),
    );
  });

  it('개발자가 아니면 쿠폰 보내기가 없다', async () => {
    as('owner');
    api('test');
    renderApp('/coupons');
    await screen.findByRole('radio', { name: /쿠폰 10장/ });
    expect(screen.queryByRole('region', { name: '쿠폰 보내기(개발자)' })).toBeNull();
  });

  it('바로 들어온 완료 화면은 구매 화면으로', async () => {
    as('owner');
    api('test');
    renderApp('/coupons/complete');
    expect(await screen.findByRole('heading', { name: '쿠폰 구매' })).toBeTruthy();
  });
});
