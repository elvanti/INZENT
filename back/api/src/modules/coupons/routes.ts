// 고객 인증 링크 쿠폰(DB 0055, 2026-12-10 사용자 결정). 링크 1개(내보험다보여 + 심평원) = 1장, 고객이 조회를 끝내 제출할 때 쓴다.
// 운영자가 내부 도구로 조직 공용분·사람에게 주고, 조직 대표·관리자가 공용분을 구성원에게 나눠 준다. 결제·유효기간 없음.
// 개발·스테이징에서는 결제 대신 테스트 충전으로 내 몫을 채울 수 있다(0070).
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
  /** 테스트 충전(결제 없이 내 몫 채우기)을 쓸 수 있는가. 개발·스테이징만 true */
  testCharge: z.boolean(),
});
const TEST_CHARGE_MAX = 1000;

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
          const testCharge = deps.couponTestCharge === true;
          if (!manager) return { ...mine, pool: null, members: null, testCharge };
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
          return { ...mine, pool, members, testCharge };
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

    // 결제가 생기기 전 시험용(2026-12-12 사용자 결정): 개발·스테이징에서 내 몫을 결제 없이 채운다. 운영은 404(없는 경로처럼)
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
            if (pgCause(e).code === 'IZC02')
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
  };
}
