// 고객 인증 링크 쿠폰 지급(DB 0055, 2026-12-10 사용자 결정). 운영자가 이메일로 사람을 찾아
// 그 사람 몫 또는 그 테넌트 공용분(지점장이 구성원에게 나눠 준다)에 넣는다. 결제·유효기간 없음.
// 잔량 변경과 감사는 DB 함수(app.coupon_grant)가 한다. 여기서는 운영자 활동 기록을 남긴다.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Sql } from './db.js';

export interface CouponContext {
  read: <T>(req: FastifyRequest, fn: (q: Sql, op: { id: string }) => Promise<T>) => Promise<T>;
  write: <T>(req: FastifyRequest, fn: (q: Sql, op: { id: string }) => Promise<T>) => Promise<T>;
  event: (q: Sql, req: FastifyRequest, operatorId: string, action: string, detail?: object) => Promise<unknown>;
  error: (status: number, code: string, message: string) => Error;
}

const REJECT: [RegExp, string][] = [
  [/not a member/, '그 테넌트의 대표·관리자·설계사가 아닙니다.'],
  [/tenant not active/, '쓸 수 없는 테넌트입니다.'],
  [/quantity/, '수량은 1~10000장입니다.'],
];

export function registerCouponRoutes(app: FastifyInstance, ctx: CouponContext) {
  app.get('/v1/coupons/accounts', (req) => {
    const { email } = z.object({ email: z.string().trim().min(3).max(254) }).parse(req.query);
    return ctx.read(req, async (q) => {
      const r = await q.query<{
        tenant_id: string;
        tenant_name: string;
        tenant_kind: string;
        user_id: string;
        user_name: string;
        role: string;
        user_balance: number;
        pool_balance: number;
      }>(`select * from app.coupon_lookup($1)`, [email]);
      return {
        items: r.rows.map((x) => ({
          tenantId: x.tenant_id,
          tenantName: x.tenant_name,
          tenantKind: x.tenant_kind,
          userId: x.user_id,
          userName: x.user_name,
          role: x.role,
          userBalance: x.user_balance,
          poolBalance: x.pool_balance,
        })),
      };
    });
  });

  app.post('/v1/coupons/grant', (req) => {
    const body = z
      .object({
        tenantId: z.uuid(),
        /** null = 공용분(대표·관리자가 나눠 준다) */
        userId: z.uuid().nullable(),
        quantity: z.number().int().min(1, '수량은 1장 이상').max(10000, '수량은 10000장 이하'),
        memo: z.string().trim().max(200).optional(),
      })
      .parse(req.body);
    return ctx.write(req, async (q, op) => {
      let balance: number;
      try {
        const r = await q.query<{ b: number }>(`select app.coupon_grant($1, $2, $3, $4, $5) b`, [
          op.id,
          body.tenantId,
          body.userId,
          body.quantity,
          body.memo ?? null,
        ]);
        balance = r.rows[0]!.b;
      } catch (e) {
        const msg = String((e as { message?: unknown }).message ?? '');
        const hit = REJECT.find(([re]) => re.test(msg));
        if (hit) throw ctx.error(400, 'grant_rejected', hit[1]);
        throw e;
      }
      await ctx.event(q, req, op.id, 'coupon_grant', {
        tenantId: body.tenantId,
        userId: body.userId,
        quantity: body.quantity,
      });
      return { balance };
    });
  });
}
