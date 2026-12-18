// 상담 일정 알림(웹 푸시, 0080). 본인 브라우저 구독을 넣고 빼고, 시험 알림을 보낸다(DB 정책 self_only).
// 서버에 VAPID 키가 없으면(BZ_WEB_PUSH_*) 설정 조회는 available=false, 등록 확인은 registered=false, 등록·시험은 503 이다.
// 구독 주소는 알려진 푸시 서비스만 받는다(서버가 그 주소로 요청을 보내므로).
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { isPushEndpoint } from '../../adapters/web-push/sender.js';
import type { AuthDeps } from '../../auth/config.js';
import { pgCause, rowsOf, type Tx } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { requireTenant } from '../../plugins/tenant.js';
import { enforce, RateLimiter } from '../../rate-limit.js';

/** 한 사람이 둘 수 있는 구독 수. 넘으면 가장 오래된 것부터 지운다 */
export const MAX_SUBSCRIPTIONS = 10;

function mapDbError(e: unknown): never {
  const c = pgCause(e).code;
  if (c === '23503' || c === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

const Endpoint = z.string().max(1000).refine(isPushEndpoint, '브라우저 푸시 서비스 주소가 아닙니다.');
const Subscription = z.object({
  endpoint: Endpoint,
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{80,100}$/),
  auth: z.string().regex(/^[A-Za-z0-9_-]{16,32}$/),
});

export function pushRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) =>
    deps.db
      .tenant({ tenantId: req.tenant!.tenantId, userId: req.auth!.sub, role: req.tenant!.role }, fn)
      .catch(mapDbError);
  const sender = () => {
    if (!deps.push) throw new HttpError(503, 'push_unavailable', '이 서버에서는 알림을 쓸 수 없습니다.');
    return deps.push;
  };

  // 본인과 현재 조직의 기기만 확인한다. 브라우저가 갖고 있는 예전 주소만으로 켜짐을 판정하지 않는다.
  const subscriptionId = (req: FastifyRequest, s: z.infer<typeof Subscription>) =>
    run(
      req,
      async (tx) =>
        rowsOf<{ id: string }>(
          await tx.execute(
            sql`select id from app.push_subscription where endpoint=${s.endpoint} and p256dh=${s.p256dh} and auth=${s.auth}`,
          ),
        )[0]?.id,
    );
  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/me/push',
      {
        preHandler: pre,
        schema: {
          operationId: 'getPushConfig',
          tags: ['push'],
          response: { 200: z.object({ available: z.boolean(), publicKey: z.string().nullable() }) },
        },
      },
      async () => ({ available: Boolean(deps.push), publicKey: deps.push?.publicKey ?? null }),
    );

    app.post(
      '/me/push/subscriptions/check',
      {
        preHandler: pre,
        schema: {
          operationId: 'checkPushSubscription',
          tags: ['push'],
          body: Subscription,
          response: { 200: z.object({ registered: z.boolean() }) },
        },
      },
      async (req, reply) => {
        reply.header('Cache-Control', 'no-store');
        return { registered: Boolean(deps.push) && Boolean(await subscriptionId(req, req.body)) };
      },
    );
    app.put(
      '/me/push/subscriptions',
      {
        preHandler: pre,
        schema: {
          operationId: 'putPushSubscription',
          tags: ['push'],
          body: Subscription,
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        sender();
        const b = req.body;
        await run(req, async (tx) => {
          // 같은 브라우저가 키를 바꿔 다시 구독할 수 있어 지우고 넣는다
          await tx.execute(sql`delete from app.push_subscription where endpoint = ${b.endpoint}`);
          await tx.execute(sql`insert into app.push_subscription (tenant_id, user_id, endpoint, p256dh, auth)
                               values (app.current_tenant(), app.current_user_id(), ${b.endpoint}, ${b.p256dh}, ${b.auth})`);
          await tx.execute(sql`delete from app.push_subscription where id in (
                                 select id from app.push_subscription order by created_at desc offset ${MAX_SUBSCRIPTIONS})`);
        });
        return reply.status(204).send(null);
      },
    );

    app.delete(
      '/me/push/subscriptions',
      {
        preHandler: pre,
        schema: {
          operationId: 'deletePushSubscription',
          tags: ['push'],
          body: z.object({ endpoint: z.string().max(1000) }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        await run(req, (tx) =>
          tx.execute(sql`delete from app.push_subscription where endpoint = ${req.body.endpoint}`),
        );
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/me/push/test',
      {
        preHandler: pre,
        schema: {
          operationId: 'sendPushTest',
          body: Subscription,
          tags: ['push'],
          response: { 200: z.object({ sent: z.number().int(), failed: z.number().int() }) },
        },
      },
      async (req, reply) => {
        const push = sender();
        enforce(limiter, reply, [{ key: `push-test:${req.auth!.sub}`, rule: { max: 5, windowSec: 10 * 60 } }]);
        const s = req.body;
        const id = await subscriptionId(req, s);
        if (!id) return { sent: 0, failed: 0 };
        const r = await push.send(
          s,
          {
            title: '알림이 켜져 있습니다',
            body: '상담 일정을 이렇게 알려 드립니다.',
            url: '/my?tab=schedule',
            tag: 'push-test',
          },
          { ttlSec: 60 },
        );
        if (r === 'gone')
          await run(req, (tx) =>
            tx.execute(
              sql`delete from app.push_subscription where id = ${id} and endpoint = ${s.endpoint} and p256dh=${s.p256dh} and auth=${s.auth}`,
            ),
          );
        return r === 'sent' ? { sent: 1, failed: 0 } : { sent: 0, failed: 1 };
      },
    );
  };
}
