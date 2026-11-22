// HTTP만: 스키마 · 문지기(액세스 토큰·최근 TOTP·속도 제한) · service 호출.
// 분실 선언·취소는 사용자 단위(키 세대는 사용자의 것, 조직 선택 불필요). N25 B: 선언·세션 취소는 최근 TOTP 필수,
// 비밀번호 재입력으로 대신하지 않는다. 메일 링크 경로(declare·cancel-by-token)는 링크 토큰(256bit)이 곧 권한이다.
// R30 이전 경로: plugins/auth·plugins/tenant(템플릿의 http/는 아직 없다).
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AuthDeps } from '../../auth/config.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { isMfaFresh } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter, RATE_RULES } from '../../rate-limit.js';
import { KeyLossCancelOut, KeyLossDeclareOut, KeyLossRequestOut, KeyLossStatusOut, LinkToken } from './schemas.js';
import { KeyLossService } from './service.js';

export function keyLossRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const rules = { ...RATE_RULES, ...deps.rateRules };
  const svc = new KeyLossService(deps.db, deps.mailer, deps.webBaseUrl);

  return async (app) => {
    const authed = requireAccess(deps.jwtSecret, now);
    const freshMfa = (mfaAt: number | null | undefined) => {
      if (!isMfaFresh(mfaAt, now())) throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
    };
    const linkLimit = (req: Parameters<typeof ipOf>[0], reply: Parameters<typeof enforce>[1]) =>
      enforce(limiter, reply, [{ key: `keyloss:ip:${ipOf(req)}`, rule: rules.keyLossLinkPerIp }]);

    app.get(
      '/key-loss',
      {
        preHandler: authed,
        schema: { operationId: 'getKeyLossStatus', tags: ['key-loss'], response: { 200: KeyLossStatusOut } },
      },
      async (req, reply) => {
        void reply.header('cache-control', 'no-store');
        return svc.status(req.auth!.sub);
      },
    );

    app.post(
      '/key-loss/request',
      {
        preHandler: authed,
        schema: { operationId: 'requestKeyLoss', tags: ['key-loss'], response: { 202: KeyLossRequestOut } },
      },
      async (req, reply) => {
        const a = req.auth!;
        freshMfa(a.mfa_at);
        enforce(limiter, reply, [{ key: `keyloss:user:${a.sub}`, rule: rules.keyLossRequestPerUser }]);
        return reply.status(202).send(await svc.request(req, a.sub));
      },
    );

    app.post(
      '/key-loss/declare',
      {
        schema: {
          operationId: 'declareKeyLoss',
          tags: ['key-loss'],
          body: LinkToken,
          response: { 200: KeyLossDeclareOut },
        },
      },
      async (req, reply) => {
        linkLimit(req, reply);
        return svc.declare(req, req.body.token);
      },
    );

    app.post(
      '/key-loss/cancel',
      {
        preHandler: authed,
        schema: { operationId: 'cancelKeyLoss', tags: ['key-loss'], response: { 200: KeyLossCancelOut } },
      },
      async (req) => {
        const a = req.auth!;
        freshMfa(a.mfa_at);
        return svc.cancel(req, a.sub);
      },
    );

    app.post(
      '/key-loss/cancel-by-token',
      {
        schema: {
          operationId: 'cancelKeyLossByToken',
          tags: ['key-loss'],
          body: LinkToken,
          response: { 200: KeyLossCancelOut },
        },
      },
      async (req, reply) => {
        linkLimit(req, reply);
        return svc.cancelByToken(req, req.body.token);
      },
    );
  };
}
