// 기기 분실 선언(DB 0076). 기기를 모두 잃어 기존 기기 승인으로 새 기기를 더할 수 없을 때 쓴다.
// - 요청(로그인 + 최근 TOTP): 30분짜리 선언 링크를 계정 메일로 보낸다. 메일함까지 가진 사람만 선언할 수 있다
// - 선언(링크, 로그인 없음): 24시간 유예 시작. 그 세대 기기 세션은 끊기고, 유예 중에는 그 기기를 다시 쓰지 못한다. 취소 링크를 메일로 보낸다
// - 취소: 메일 취소 링크 또는 로그인 + 최근 TOTP
// - 유예가 끝난 뒤 첫 기기 등록(routes.ts registerFirstDevice)이 key_loss_finish_self로 이전 기기를 폐기하고 새 세대로 시작한다
// 토큰은 평문을 메일에만 싣고 DB에는 해시만 넣는다. 메일 본문에는 개인정보를 넣지 않는다.
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { hashToken, newToken } from '@inzent/server-core';
import { audit } from '../../audit.js';
import { pgCause, rowsOf } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { isMfaFresh } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter, RATE_RULES } from '../../rate-limit.js';

const bytea = (b: Uint8Array) => sql`${Buffer.from(b)}::bytea`;
const rejected = (e: unknown, ...texts: string[]) =>
  pgCause(e).code === 'P0001' && texts.some((t) => (pgCause(e).message ?? '').includes(t));
const LinkToken = z.object({ token: z.string().min(20).max(100) });
const invalidLink = () => new HttpError(400, 'key_loss_invalid', '링크가 만료되었거나 이미 사용되었습니다.');

export const KeyLossStatus = z.object({
  /** none: 등록한 기기 키가 없음(처음이거나 파기 뒤), active: 정상, loss_pending: 분실 선언 유예 중 */
  status: z.enum(['none', 'active', 'loss_pending']),
  declaredAt: z.string().nullable(),
  cooldownUntil: z.string().nullable(),
});

export function keyLossRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const rules = { ...RATE_RULES, ...deps.rateRules };
  const freshOrThrow = (req: FastifyRequest) => {
    if (!isMfaFresh(req.auth!.mfa_at, now()))
      throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
  };
  const send = (req: FastifyRequest, to: string, subject: string, text: string, what: string) =>
    deps.mailer
      .send({ to, subject, text })
      .catch((e: unknown) =>
        req.log.warn(
          { mail: what, mailErrorCode: (e as { code?: unknown })?.code ?? 'unknown' },
          'key loss mail failed',
        ),
      );

  return async (app) => {
    const authed = requireAccess(deps.jwtSecret, now, deps.db);

    app.get(
      '/devices/loss',
      {
        preHandler: authed,
        schema: { operationId: 'getKeyLossStatus', tags: ['devices'], response: { 200: KeyLossStatus } },
      },
      async (req) => {
        const g = await deps.db.user(req.auth!.sub, async (tx) =>
          rowsOf<{ status: 'active' | 'loss_pending'; declared: string | null; until: string | null }>(
            await tx.execute(sql`select status, to_char(loss_declared_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') declared,
                                        to_char(loss_cooldown_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') until
                                   from app.key_generation where user_id = ${req.auth!.sub} and status in ('active','loss_pending')`),
          ),
        );
        const r = g[0];
        return {
          status: r?.status ?? ('none' as const),
          declaredAt: r?.declared ?? null,
          cooldownUntil: r?.until ?? null,
        };
      },
    );

    app.post(
      '/devices/loss/request',
      {
        preHandler: authed,
        schema: {
          operationId: 'requestKeyLoss',
          tags: ['devices'],
          response: { 202: z.object({ expiresAt: z.string() }) },
        },
      },
      async (req, reply) => {
        const a = req.auth!;
        freshOrThrow(req);
        enforce(limiter, reply, [{ key: `key-loss:user:${a.sub}`, rule: rules.keyLossPerUser }]);
        const t = newToken();
        const r = await deps.db
          .user(a.sub, async (tx) => {
            const exp = rowsOf<{ e: string }>(
              await tx.execute(sql`select to_char(app.key_loss_request(${bytea(t.hash)}) at time zone 'UTC',
                                                  'YYYY-MM-DD"T"HH24:MI:SS"Z"') e`),
            )[0]!.e;
            await audit(tx, req, { action: 'key_loss_request', actorId: a.sub });
            const email = rowsOf<{ email: string }>(
              await tx.execute(sql`select email::text as email from app.app_user where id = ${a.sub}`),
            )[0]!.email;
            return { exp, email };
          })
          .catch((e: unknown) => {
            if (rejected(e, 'no active key generation'))
              throw new HttpError(409, 'no_active_keys', '분실 선언할 기기 키가 없습니다.');
            throw e;
          });
        await send(
          req,
          r.email,
          '[보존] 기기 분실 선언 확인',
          `아래 링크를 열면 기기 분실 선언이 시작됩니다. 링크는 30분 동안 한 번만 쓸 수 있습니다.\n${deps.webBaseUrl}/key-loss#token=${t.raw}\n` +
            '선언하면 등록된 모든 기기의 로그인이 바로 끊기고, 24시간 뒤 새 기기를 첫 기기로 등록할 수 있습니다. 그 전에는 언제든 취소할 수 있습니다.\n' +
            '요청하지 않았다면 이 메일을 무시하고 비밀번호를 바꿔 주세요.',
          'key_loss_request',
        );
        return reply.status(202).send({ expiresAt: r.exp });
      },
    );

    app.post(
      '/devices/loss/cancel',
      {
        preHandler: authed,
        schema: { operationId: 'cancelKeyLoss', tags: ['devices'], response: { 204: z.null() } },
      },
      async (req, reply) => {
        const a = req.auth!;
        freshOrThrow(req);
        await deps.db
          .user(a.sub, async (tx) => {
            await tx.execute(sql`select app.key_loss_cancel()`);
            await audit(tx, req, { action: 'key_loss_cancel', actorId: a.sub, meta: { method: 'session' } });
          })
          .catch((e: unknown) => {
            if (rejected(e, 'nothing to cancel'))
              throw new HttpError(409, 'nothing_to_cancel', '진행 중인 분실 선언이 없습니다.');
            throw e;
          });
        return reply.status(204).send(null);
      },
    );

    // ── 메일 링크(로그인 없음) ──
    app.post(
      '/auth/key-loss/declare',
      {
        schema: {
          operationId: 'declareKeyLoss',
          tags: ['auth'],
          body: LinkToken,
          response: { 200: z.object({ cooldownUntil: z.string() }) },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `key-loss-link:ip:${ipOf(req)}`, rule: rules.keyLossLinkPerIp }]);
        const cancel = newToken();
        const r = await deps.db
          .anon(async (tx) => {
            const d = rowsOf<{ u: string; until: string }>(
              await tx.execute(sql`select loss_user_id u, to_char(cooldown_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') until
                                     from app.key_loss_declare(${bytea(hashToken(req.body.token))}, ${bytea(cancel.hash)})`),
            )[0]!;
            await audit(tx, req, { action: 'key_loss_declare', actorId: d.u, meta: { method: 'mail_link' } });
            return d;
          })
          .catch((e: unknown) => {
            if (rejected(e, 'key loss not accepted')) throw invalidLink();
            throw e;
          });
        const email = await deps.db.user(
          r.u,
          async (tx) =>
            rowsOf<{ email: string }>(
              await tx.execute(sql`select email::text as email from app.app_user where id = ${r.u}`),
            )[0]!.email,
        );
        await send(
          req,
          email,
          '[보존] 기기 분실 선언이 시작되었습니다',
          '등록된 모든 기기의 로그인을 끊었습니다. 24시간이 지나면 새 기기를 첫 기기로 등록할 수 있고, 그때 이전 기기는 모두 폐기됩니다.\n' +
            `본인이 한 것이 아니거나 기기를 찾았다면 아래 링크로 취소하세요(유예가 끝날 때까지 쓸 수 있습니다).\n${deps.webBaseUrl}/key-loss/cancel#token=${cancel.raw}`,
          'key_loss_declare',
        );
        return { cooldownUntil: r.until };
      },
    );

    app.post(
      '/auth/key-loss/cancel',
      {
        schema: { operationId: 'cancelKeyLossByLink', tags: ['auth'], body: LinkToken, response: { 204: z.null() } },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `key-loss-link:ip:${ipOf(req)}`, rule: rules.keyLossLinkPerIp }]);
        await deps.db
          .anon(async (tx) => {
            const u = rowsOf<{ u: string }>(
              await tx.execute(sql`select app.key_loss_cancel_by_token(${bytea(hashToken(req.body.token))}) u`),
            )[0]!.u;
            await audit(tx, req, { action: 'key_loss_cancel', actorId: u, meta: { method: 'mail_link' } });
          })
          .catch((e: unknown) => {
            if (rejected(e, 'key loss not accepted')) throw invalidLink();
            throw e;
          });
        return reply.status(204).send(null);
      },
    );
  };
}
