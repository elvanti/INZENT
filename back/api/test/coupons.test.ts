import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { couponTestChargeAllowed } from '../src/config';
import { bearer, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// 쿠폰 잔량·나눠 주기(0055). 운영자 지급은 admin-api 테스트가 본다. 여기서는 공용분을 DB 에 바로 넣는다
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let P: KeyedUser;
let ownerToken: string;
let tenantId: string;
const call = (method: 'GET' | 'POST', url: string, tok: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(tok), payload: payload as object | undefined });

beforeAll(async () => {
  t = await startTestApp();
  ({ planner: P, ownerToken, tenantId } = await orgWithKeyedPlanner(t, 'cp'));
  await t.pg.query(`insert into app.coupon_wallet (tenant_id, user_id, balance) values ($1, null, 10)`, [tenantId]);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('쿠폰', () => {
  it('대표는 공용분과 구성원 몫을 보고 나눠 준다. 설계사는 자기 몫만 본다', async () => {
    const before = (await call('GET', '/coupons', ownerToken)).json();
    expect(before).toMatchObject({ balance: 0, reserved: 0, pool: 10 });
    expect(before.members.map((m: { role: string; balance: number }) => [m.role, m.balance]).sort()).toEqual([
      ['owner', 0],
      ['planner', 0],
    ]);
    const d = await call('POST', '/coupons/distribute', ownerToken, { userId: P.userId, quantity: 3 });
    expect([d.statusCode, d.json()]).toEqual([200, { pool: 7 }]);
    expect((await call('GET', '/coupons', P.fresh)).json()).toEqual({
      balance: 3,
      reserved: 0,
      pool: null,
      members: null,
      testCharge: false,
      devSend: false,
    });
    const after = (await call('GET', '/coupons', ownerToken)).json();
    expect(after.members.find((m: { userId: string }) => m.userId === P.userId).balance).toBe(3);
  });

  it('모자라면 409, 남의 사람은 400, 설계사는 403', async () => {
    const over = await call('POST', '/coupons/distribute', ownerToken, { userId: P.userId, quantity: 8 });
    expect([over.statusCode, over.json().error.code]).toEqual([409, 'coupon_insufficient']);
    const stranger = await call('POST', '/coupons/distribute', ownerToken, { userId: crypto.randomUUID(), quantity: 1 });
    expect([stranger.statusCode, stranger.json().error.code]).toEqual([400, 'coupon_member_invalid']);
    const byPlanner = await call('POST', '/coupons/distribute', P.fresh, { userId: P.userId, quantity: 1 });
    expect(byPlanner.statusCode).toBe(403);
    expect((await call('GET', '/coupons', ownerToken)).json().pool).toBe(7);
  });

  it('테스트 충전: 꺼져 있으면(운영) 404, 켜면(개발·스테이징) 개발자 계정(0072)만 결제 없이 내 몫을 채운다', async () => {
    await t.pg.query(`update app.app_user set developer = true where id = $1`, [P.userId]);
    const off = await call('POST', '/coupons/test-charge', P.fresh, { quantity: 10 });
    expect(off.statusCode).toBe(404);
    t.deps.couponTestCharge = true;
    try {
      // 개발자가 아닌 대표는 화면에 버튼이 없고, 불러도 없는 기능이다
      expect((await call('GET', '/coupons', ownerToken)).json()).toMatchObject({ testCharge: false, devSend: false });
      expect((await call('POST', '/coupons/test-charge', ownerToken, { quantity: 1 })).statusCode).toBe(404);
      expect((await call('GET', '/coupons', P.fresh)).json()).toMatchObject({ balance: 3, testCharge: true, devSend: true });
      const on = await call('POST', '/coupons/test-charge', P.fresh, { quantity: 100 });
      expect([on.statusCode, on.json()]).toEqual([200, { balance: 103 }]);
      expect((await call('POST', '/coupons/test-charge', P.fresh, { quantity: 1001 })).statusCode).toBe(400);
      expect((await call('POST', '/coupons/test-charge', P.fresh, { quantity: 0 })).statusCode).toBe(400);
    } finally {
      t.deps.couponTestCharge = undefined;
    }
    expect((await call('GET', '/coupons', P.fresh)).json()).toMatchObject({ balance: 103, testCharge: false });
  });

  it('개발자 쿠폰 보내기: 이메일로 찾아 그 사람 몫에 넣는다. 운영이거나 개발자가 아니면 404', async () => {
    const email = (
      await t.pg.query<{ e: string }>(
        `select u.email::text e from app.app_user u join app.membership m on m.user_id = u.id
          where m.tenant_id = $1 and m.role = 'owner'`,
        [tenantId],
      )
    ).rows[0]!.e;
    const q = `/coupons/dev/targets?email=${encodeURIComponent(email)}`;
    expect((await call('GET', q, P.fresh)).statusCode).toBe(404); // 운영(꺼짐)
    t.deps.couponTestCharge = true;
    try {
      const found = await call('GET', q, P.fresh);
      expect(found.statusCode).toBe(200);
      const [target] = found.json().items;
      expect(target).toMatchObject({ tenantId, role: 'owner', balance: 0 });
      const sent = await call('POST', '/coupons/dev/send', P.fresh, {
        tenantId,
        userId: target.userId,
        quantity: 7,
        memo: '시험',
      });
      expect([sent.statusCode, sent.json()]).toEqual([200, { balance: 7 }]);
      expect((await call('GET', '/coupons', ownerToken)).json().balance).toBe(7);
      const stranger = await call('POST', '/coupons/dev/send', P.fresh, {
        tenantId,
        userId: crypto.randomUUID(),
        quantity: 1,
      });
      expect([stranger.statusCode, stranger.json().error.code]).toEqual([400, 'coupon_member_invalid']);
      // 개발자가 아닌 대표는 찾지도 보내지도 못한다
      expect((await call('GET', q, ownerToken)).statusCode).toBe(404);
      const byOwner = await call('POST', '/coupons/dev/send', ownerToken, { tenantId, userId: P.userId, quantity: 1 });
      expect(byOwner.statusCode).toBe(404);
      expect((await call('GET', '/coupons/dev/targets?email=nobody%40x.com', P.fresh)).json()).toEqual({ items: [] });
    } finally {
      t.deps.couponTestCharge = undefined;
    }
  });

  it('테스트 충전은 BZ_ENV 개발·테스트·스테이징만 열고 운영은 닫는다', () => {
    expect(['development', 'test', 'staging', 'production', 'prod', undefined].map(couponTestChargeAllowed)).toEqual([
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });

  it('묶음 구매: 운영(꺼짐)은 묶음만 보이고 사면 503, 스테이징(켜짐)은 서버 가격으로 사서 몫·구매 내역이 는다', async () => {
    const off = (await call('GET', '/coupons/bundles', P.fresh)).json();
    expect(off.payment).toBe('unavailable');
    expect(off.items.map((b: { id: string; quantity: number; priceKrw: number }) => [b.id, b.quantity, b.priceKrw])).toEqual([
      ['c10', 10, 9900],
      ['c30', 30, 27000],
      ['c100', 100, 79000],
    ]);
    const blocked = await call('POST', '/coupons/purchase', P.fresh, { bundleId: 'c10' });
    expect(blocked.statusCode).toBe(503); // 5xx 는 서버가 code 를 가린다(errors.ts)
    t.deps.couponTestCharge = true;
    try {
      expect((await call('GET', '/coupons/bundles', P.fresh)).json().payment).toBe('test');
      const before = (await call('GET', '/coupons', P.fresh)).json().balance as number;
      const r = await call('POST', '/coupons/purchase', P.fresh, { bundleId: 'c30' });
      expect(r.statusCode).toBe(200);
      expect(r.json().balance).toBe(before + 30);
      const bad = await call('POST', '/coupons/purchase', P.fresh, { bundleId: 'nope' });
      expect([bad.statusCode, bad.json().error.code]).toEqual([400, 'bundle_invalid']);
      const orders = (await call('GET', '/coupons/orders', P.fresh)).json().items;
      expect(orders).toEqual([
        {
          id: r.json().orderId,
          bundleName: '쿠폰 30장',
          quantity: 30,
          amountKrw: 27000,
          payment: 'test',
          paidAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
        },
      ]);
      expect((await call('GET', '/coupons/orders', ownerToken)).json().items).toEqual([]); // 남의 구매는 대표도 안 보인다
    } finally {
      t.deps.couponTestCharge = undefined;
    }
  });
});
