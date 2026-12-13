// 고객 인증 링크 쿠폰(DB 0055, 2026-12-10 사용자 결정). 링크 1개(내보험다보여 + 심평원) = 1장, 고객이 조회를 끝내 제출할 때 쓴다.
// 운영자가 내부 도구로 조직 공용분·사람에게 주고, 조직 대표·관리자가 공용분을 구성원에게 나눠 준다. 결제·유효기간 없음.
// 개발·스테이징에서는 결제 대신 시험 결제(0071 묶음 구매)로 내 몫을 채운다. 운영 결제는 토스 연동 뒤.
// 개발자 계정(0072, app_user.developer)만 개발·스테이징에서 테스트 충전(0070)과 다른 계정에 쿠폰 보내기를 쓴다.
// 잔량 변경은 DB DEFINER 함수만 한다(앱은 몫 테이블에 쓰기 권한이 없다).
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { pgCause, rowsOf } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

const Member = z.object({ userId: z.uuid(), name: z.string(), role: z.string(), balance: z.number().int() });
const CouponsOut = z.object({
  /** 내 몫 */
  balance: z.number().int(),
  /** 아직 열린(만료 전) 내 링크 수. 새 링크는 balance - reserved 가 1 이상일 때 보낸다 */
  reserved: z.number().int(),
  /** 공용분(운영자가 지점장 몫으로 준 것). 대표·관리자에게만(그 밖은 null) */
  pool: z.number().int().nullable(),
  /** 나눠 받을 수 있는 구성원과 몫. 대표·관리자에게만 */
  members: z.array(Member).nullable(),
  /** 테스트 충전(결제 없이 내 몫 채우기)을 쓸 수 있는가. 개발·스테이징의 개발자 계정만 true */
  testCharge: z.boolean(),
  /** 다른 계정에 쿠폰 보내기를 쓸 수 있는가. 개발·스테이징의 개발자 계정만 true */
  devSend: z.boolean(),
});
const DevTarget = z.object({
  tenantId: z.uuid(),
  tenantName: z.string(),
  /** solo = 혼자 쓰는 계정, org = 조직 */
  tenantKind: z.string(),
  userId: z.uuid(),
  userName: z.string(),
  role: z.string(),
  balance: z.number().int(),
});
const TEST_CHARGE_MAX = 1000;
const Bundle = z.object({ id: z.string(), name: z.string(), quantity: z.number().int(), priceKrw: z.number().int() });
const Order = z.object({
  id: z.uuid(),
  bundleName: z.string(),
  quantity: z.number().int(),
  amountKrw: z.number().int(),
  /** test = 개발·스테이징 시험 결제(실제 결제 없음) */
  payment: z.enum(['test']),
  paidAt: z.string(),
});

export function couponRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctx = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/coupons',
      {
        preHandler: pre,
        schema: { operationId: 'getCoupons', tags: ['coupons'], response: { 200: CouponsOut } },
      },
      async (req) => {
        const me = req.auth!.sub;
        const manager = ['owner', 'admin'].includes(req.tenant!.role);
        return deps.db.tenant(ctx(req), async (tx) => {
          const mine = rowsOf<{ balance: number; reserved: number }>(
            await tx.execute(sql`select
                coalesce((select balance from app.coupon_wallet where user_id = ${me}), 0)::int as balance,
                (select count(*) from app.unclaimed_request where created_by = ${me} and coupon
                   and status in ('pending','opened') and expires_at > now() and attempts < max_attempts)::int as reserved`),
          )[0]!;
          const dev =
            deps.couponTestCharge === true &&
            rowsOf<{ d: boolean }>(await tx.execute(sql`select app.is_developer() as d`))[0]!.d;
          const flags = { testCharge: dev, devSend: dev };
          if (!manager) return { ...mine, pool: null, members: null, ...flags };
          const pool = rowsOf<{ b: number }>(
            await tx.execute(
              sql`select coalesce((select balance from app.coupon_wallet where user_id is null), 0)::int as b`,
            ),
          )[0]!.b;
          const members = rowsOf<{ userId: string; name: string; role: string; balance: number }>(
            await tx.execute(sql`select m.user_id as "userId", u.name, m.role::text as role, coalesce(w.balance, 0)::int as balance
                                   from app.membership m join app.app_user u on u.id = m.user_id
                                   left join app.coupon_wallet w on w.user_id = m.user_id
                                  where m.tenant_id = app.current_tenant() and m.status = 'active'
                                    and m.role in ('owner','admin','team_lead','planner') and u.status = 'active'
                                  order by u.name, m.user_id`),
          );
          return { ...mine, pool, members, ...flags };
        });
      },
    );

    app.post(
      '/coupons/distribute',
      {
        preHandler: pre,
        schema: {
          operationId: 'distributeCoupons',
          tags: ['coupons'],
          body: z.object({ userId: z.uuid(), quantity: z.number().int().min(1).max(10000) }),
          response: { 200: z.object({ pool: z.number().int() }) },
        },
      },
      async (req) => {
        permit(req, 'member.manage', now());
        const pool = await deps.db
          .tenant(
            ctx(req),
            async (tx) =>
              rowsOf<{ pool: number }>(
                await tx.execute(
                  sql`select app.coupon_distribute(${req.body.userId}::uuid, ${req.body.quantity}) as pool`,
                ),
              )[0]!.pool,
          )
          .catch((e: unknown) => {
            const code = pgCause(e).code;
            if (code === 'IZC01') throw new HttpError(409, 'coupon_insufficient', '나눠 줄 쿠폰이 모자랍니다.');
            if (code === 'IZC02')
              throw new HttpError(400, 'coupon_member_invalid', '쿠폰을 받을 수 있는 구성원이 아닙니다.');
            if (code === '42501')
              throw new HttpError(403, 'forbidden', '조직 대표·관리자만 쿠폰을 나눠 줄 수 있습니다.');
            throw e;
          });
        return { pool };
      },
    );

    // 결제가 생기기 전 시험용(2026-12-12 사용자 결정): 개발·스테이징에서 내 몫을 결제 없이 채운다.
    // 개발자 계정만(0072). 운영이거나 개발자가 아니면 404(없는 경로처럼)
    app.post(
      '/coupons/test-charge',
      {
        preHandler: pre,
        schema: {
          operationId: 'testChargeCoupons',
          tags: ['coupons'],
          body: z.object({ quantity: z.number().int().min(1).max(TEST_CHARGE_MAX) }),
          response: { 200: z.object({ balance: z.number().int() }) },
        },
      },
      async (req) => {
        if (deps.couponTestCharge !== true) throw new HttpError(404, 'not_found', '없는 기능입니다.');
        const balance = await deps.db
          .tenant(
            ctx(req),
            async (tx) =>
              rowsOf<{ balance: number }>(
                await tx.execute(sql`select app.coupon_test_charge(${req.body.quantity}) as balance`),
              )[0]!.balance,
          )
          .catch((e: unknown) => {
            const code = pgCause(e).code;
            if (code === '42501') throw new HttpError(404, 'not_found', '없는 기능입니다.');
            if (code === 'IZC02')
              throw new HttpError(
                403,
                'forbidden',
                '쿠폰을 가질 수 있는 구성원(대표·관리자·팀장·설계사)만 채울 수 있습니다.',
              );
            throw e;
          });
        return { balance };
      },
    );

    // 개발자 쿠폰 보내기(0072, 2026-12-13 사용자 결정): 이메일로 사람을 찾아 그 사람이 속한 곳의 몫에 넣는다.
    // 개발·스테이징의 개발자 계정만. 운영이거나 개발자가 아니면 404(없는 경로처럼)
    const devOnly = () => {
      if (deps.couponTestCharge !== true) throw new HttpError(404, 'not_found', '없는 기능입니다.');
    };
    const notDev = (e: unknown) => {
      if (pgCause(e).code === '42501') throw new HttpError(404, 'not_found', '없는 기능입니다.');
      throw e;
    };
    app.get(
      '/coupons/dev/targets',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCouponDevTargets',
          tags: ['coupons'],
          querystring: z.object({ email: z.email().max(254) }),
          response: { 200: z.object({ items: z.array(DevTarget) }) },
        },
      },
      async (req) => {
        devOnly();
        const items = await deps.db
          .tenant(ctx(req), async (tx) =>
            rowsOf<z.infer<typeof DevTarget>>(
              await tx.execute(sql`select tenant_id as "tenantId", tenant_name as "tenantName", tenant_kind as "tenantKind",
                                          user_id as "userId", user_name as "userName", role, user_balance as balance
                                     from app.coupon_dev_lookup(${req.query.email})`),
            ),
          )
          .catch(notDev);
        return { items };
      },
    );

    app.post(
      '/coupons/dev/send',
      {
        preHandler: pre,
        schema: {
          operationId: 'sendCouponsAsDeveloper',
          tags: ['coupons'],
          body: z.object({
            tenantId: z.uuid(),
            userId: z.uuid(),
            quantity: z.number().int().min(1).max(10000),
            memo: z.string().max(200).optional(),
          }),
          response: { 200: z.object({ balance: z.number().int() }) },
        },
      },
      async (req) => {
        devOnly();
        const { tenantId, userId, quantity, memo } = req.body;
        const balance = await deps.db
          .tenant(
            ctx(req),
            async (tx) =>
              rowsOf<{ balance: number }>(
                await tx.execute(
                  sql`select app.coupon_dev_grant(${tenantId}::uuid, ${userId}::uuid, ${quantity}, ${memo ?? null}) as balance`,
                ),
              )[0]!.balance,
          )
          .catch((e: unknown) => {
            if (pgCause(e).code === 'IZC02')
              throw new HttpError(400, 'coupon_member_invalid', '쿠폰을 받을 수 있는 계정이 아닙니다.');
            return notDev(e);
          });
        return { balance };
      },
    );

    // 쿠폰 개인 구매(0071, 2026-12-12 사용자 결정). 묶음 가격은 서버(ref.coupon_bundle)의 것만 쓴다.
    // payment: test = 개발·스테이징 시험 결제(결제 없이 통과), unavailable = 운영(토스 연동 전이라 살 수 없다)
    app.get(
      '/coupons/bundles',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCouponBundles',
          tags: ['coupons'],
          response: { 200: z.object({ items: z.array(Bundle), payment: z.enum(['test', 'unavailable']) }) },
        },
      },
      async (req) => {
        const items = await deps.db.tenant(ctx(req), async (tx) =>
          rowsOf<z.infer<typeof Bundle>>(
            await tx.execute(sql`select id, name, quantity, price_krw as "priceKrw" from ref.coupon_bundle
                                  where active order by sort, quantity`),
          ),
        );
        return { items, payment: deps.couponTestCharge === true ? ('test' as const) : ('unavailable' as const) };
      },
    );

    app.post(
      '/coupons/purchase',
      {
        preHandler: pre,
        schema: {
          operationId: 'purchaseCoupons',
          tags: ['coupons'],
          body: z.object({ bundleId: z.string().min(1).max(20) }),
          response: { 200: z.object({ orderId: z.uuid(), balance: z.number().int() }) },
        },
      },
      async (req) => {
        if (deps.couponTestCharge !== true)
          throw new HttpError(503, 'payment_unavailable', '결제 준비 중입니다. 조금만 기다려 주세요.');
        const row = await deps.db
          .tenant(
            ctx(req),
            async (tx) =>
              rowsOf<{ orderId: string; balance: number }>(
                await tx.execute(
                  sql`select order_id as "orderId", balance from app.coupon_test_purchase(${req.body.bundleId})`,
                ),
              )[0]!,
          )
          .catch((e: unknown) => {
            const code = pgCause(e).code;
            if (code === 'IZC03') throw new HttpError(400, 'bundle_invalid', '살 수 없는 상품입니다.');
            if (code === 'IZC02')
              throw new HttpError(
                403,
                'forbidden',
                '쿠폰을 가질 수 있는 구성원(대표·관리자·팀장·설계사)만 살 수 있습니다.',
              );
            throw e;
          });
        return row;
      },
    );

    app.get(
      '/coupons/orders',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCouponOrders',
          tags: ['coupons'],
          response: { 200: z.object({ items: z.array(Order) }) },
        },
      },
      async (req) => {
        const items = await deps.db.tenant(ctx(req), async (tx) =>
          rowsOf<z.infer<typeof Order>>(
            await tx.execute(sql`select o.id, b.name as "bundleName", o.quantity, o.amount_krw as "amountKrw", o.payment,
                                        to_char(o.paid_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as "paidAt"
                                   from app.coupon_order o join ref.coupon_bundle b on b.id = o.bundle_id
                                  where o.user_id = ${req.auth!.sub}
                                  order by o.created_at desc limit 50`),
          ),
        );
        return { items };
      },
    );
  };
}
