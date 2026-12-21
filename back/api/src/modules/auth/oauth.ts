// 소셜 로그인(네이버·카카오·구글, 0089). 두 흐름:
//  ① 로그인 화면·가입 화면 → 업체 → 연동된 계정이면 로그인(TOTP 를 켰으면 2단계), 없으면 가입 화면을 채울 정보(signupToken)
//  ② 로그인한 사람이 보안 설정에서 연동 붙이기
// 업체에서 돌아오는 주소는 웹(/auth/callback/<업체>)이고, 웹이 같은 출처 fetch 로 code·state 를 넘긴다(refresh 쿠키가 Strict 라서).
// 로그인 CSRF 방지: state 는 서명 토큰이고, 시작할 때 심은 __Host-oauth 쿠키 원문의 해시를 품는다. 같은 브라우저만 마친다.
// 비밀번호는 그대로 필수다(소셜 가입은 입력을 채울 뿐). 이메일이 같다고 기존 계정에 자동으로 붙이지 않는다(로그인 뒤 직접 연동).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { b64url, newToken, sha256 } from '@inzent/server-core';
import { OAUTH_COOKIE, OAUTH_SIGNUP_TTL_SEC, OAUTH_STATE_TTL_SEC, type AuthDeps } from '../../auth/config.js';
import { signJwt, verifyJwt } from '../../auth/jwt.js';
import {
  OAUTH_PROVIDERS,
  OAuthError,
  type OAuthProfile,
  type OAuthProviderId,
} from '../../adapters/oauth/providers.js';
import { audit } from '../../audit.js';
import { pgCause, rowsOf, type Tx } from '../../db.js';
import { HttpError } from '../../http-error.js';

const LABEL: Record<OAuthProviderId, string> = { naver: '네이버', kakao: '카카오', google: '구글' };
const Provider = z.enum(OAUTH_PROVIDERS);
const Params = z.object({ provider: Provider });
const Callback = z.object({ code: z.string().min(1).max(2048), state: z.string().min(1).max(4096) });
const TokenOut = z.object({ accessToken: z.string(), expiresIn: z.number().int() });

const STATE_INVALID = () =>
  new HttpError(400, 'oauth_state_invalid', '소셜 로그인 요청이 만료되었습니다. 처음부터 다시 해 주세요.');

/** authRoutes 안의 세션 만들기·MFA 대기 토큰(같은 규칙을 그대로 쓴다) */
export interface OAuthHelpers {
  nowSec(): number;
  assertOrigin(req: FastifyRequest): void;
  authed: { preHandler: (req: FastifyRequest) => Promise<void> };
  limit(req: FastifyRequest, reply: FastifyReply): void;
  parseCookie(header: string | undefined, name: string): string | null;
  startSession(
    req: FastifyRequest,
    reply: FastifyReply,
    userId: string,
    stamp: string,
    via: string,
  ): Promise<z.infer<typeof TokenOut>>;
  mfaPending(userId: string, stamp: string): { mfaRequired: true; mfaToken: string };
}

/** 가입 본문의 oauthToken: 서명·만료 확인. 틀리면 가입 전에 거절한다 */
export function verifySignupToken(deps: AuthDeps, token: string, nowSec: number) {
  const c = verifyJwt(deps.jwtSecret, token, 'oauth_signup', nowSec);
  if (!c || !(OAUTH_PROVIDERS as readonly string[]).includes(c.prv))
    throw new HttpError(
      400,
      'oauth_signup_expired',
      '소셜 계정 확인이 만료되었습니다. 다시 연동하거나 소셜 연동 없이 가입해 주세요.',
    );
  return c;
}

/** 본인 문맥에서 연동 붙이기 + 감사. 23505 는 부른 쪽이 다룬다 */
async function insertIdentity(
  tx: Tx,
  req: FastifyRequest,
  userId: string,
  provider: string,
  subject: string,
  email: string | null,
) {
  await tx.execute(sql`insert into app.user_identity (user_id, provider, subject, email)
                       values (${userId}, ${provider}, ${subject}, ${email})`);
  await audit(tx, req, { action: 'oauth_link', actorId: userId, meta: { method: provider } });
}

/**
 * 가입 직후 붙이기(새 계정의 본인 문맥). 그 사이 같은 소셜 계정이 다른 사람에게 붙었으면(경합) 붙이지 않고 가입은 그대로 둔다
 * (나중에 보안 설정에서 연동할 수 있다)
 */
export async function attachAfterSignup(
  deps: AuthDeps,
  req: FastifyRequest,
  userId: string,
  c: { prv: string; sub: string; em: string | null },
) {
  try {
    await deps.db.user(userId, (tx) => insertIdentity(tx, req, userId, c.prv, c.sub, c.em));
  } catch (e) {
    if (pgCause(e).code !== '23505') throw e;
    req.log.warn({ provider: c.prv }, 'oauth identity already linked at signup');
  }
}

export function registerOAuthRoutes(app: FastifyInstance, deps: AuthDeps, h: OAuthHelpers) {
  const r = app.withTypeProvider<ZodTypeProvider>();
  const redirectUri = (p: OAuthProviderId) => `${deps.webBaseUrl}/auth/callback/${p}`;
  const providerOf = (p: OAuthProviderId) => {
    const x = deps.oauth?.[p];
    if (!x) throw new HttpError(404, 'oauth_unavailable', `${LABEL[p]} 로그인을 지금은 쓸 수 없습니다.`);
    return x;
  };
  const setCookie = (reply: FastifyReply, v: string, maxAge: number) =>
    reply.header('set-cookie', `${OAUTH_COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);

  function begin(
    reply: FastifyReply,
    p: OAuthProviderId,
    intent: 'login' | 'link',
    sub = '',
    sid: string | null = null,
  ) {
    const provider = providerOf(p);
    const binder = newToken();
    const iat = h.nowSec();
    const state = signJwt(deps.jwtSecret, {
      use: 'oauth_state',
      sub,
      prv: p,
      int: intent,
      sid,
      bnd: b64url(binder.hash),
      iat,
      exp: iat + OAUTH_STATE_TTL_SEC,
    });
    setCookie(reply, binder.raw, OAUTH_STATE_TTL_SEC);
    return { url: provider.authorizeUrl({ state, redirectUri: redirectUri(p) }) };
  }

  /** state·쿠키 확인 → 업체에서 프로필. 쿠키는 성공·실패와 상관없이 지운다(한 번만) */
  async function finish(
    req: FastifyRequest,
    reply: FastifyReply,
    p: OAuthProviderId,
    intent: 'login' | 'link',
    body: z.infer<typeof Callback>,
  ): Promise<{ profile: OAuthProfile; sub: string; sid: string | null }> {
    h.assertOrigin(req);
    const provider = providerOf(p);
    const raw = h.parseCookie(req.headers.cookie, OAUTH_COOKIE);
    setCookie(reply, '', 0);
    const st = verifyJwt(deps.jwtSecret, body.state, 'oauth_state', h.nowSec());
    if (!st || st.prv !== p || st.int !== intent || !raw || b64url(sha256(raw)) !== st.bnd) throw STATE_INVALID();
    try {
      const profile = await provider.profile({ code: body.code, state: body.state, redirectUri: redirectUri(p) });
      return { profile, sub: st.sub, sid: st.sid };
    } catch (e) {
      if (!(e instanceof OAuthError)) throw e;
      req.log.warn({ provider: p, reason: e.reason }, 'oauth provider failed');
      throw new HttpError(502, 'oauth_failed', `${LABEL[p]}에서 계정 정보를 받지 못했습니다. 다시 시도해 주세요.`);
    }
  }

  r.get(
    '/oauth/providers',
    {
      schema: {
        operationId: 'oauthProviders',
        tags: ['auth'],
        response: { 200: z.object({ providers: z.array(Provider) }) },
      },
    },
    async () => ({ providers: OAUTH_PROVIDERS.filter((p) => deps.oauth?.[p]) }),
  );

  r.post(
    '/oauth/:provider/start',
    {
      schema: {
        operationId: 'oauthStart',
        tags: ['auth'],
        params: Params,
        response: { 200: z.object({ url: z.string() }) },
      },
    },
    async (req, reply) => {
      h.limit(req, reply);
      return begin(reply, req.params.provider, 'login');
    },
  );

  r.post(
    '/oauth/:provider/link/start',
    {
      ...h.authed,
      schema: {
        operationId: 'oauthLinkStart',
        tags: ['auth'],
        params: Params,
        response: { 200: z.object({ url: z.string() }) },
      },
    },
    async (req, reply) => begin(reply, req.params.provider, 'link', req.auth!.sub, req.auth!.sid),
  );

  r.post(
    '/oauth/:provider/login',
    {
      schema: {
        operationId: 'oauthLogin',
        tags: ['auth'],
        params: Params,
        body: Callback,
        response: {
          200: z.union([
            TokenOut,
            z.object({ mfaRequired: z.literal(true), mfaToken: z.string() }),
            z.object({
              signupRequired: z.literal(true),
              /** 가입 본문의 oauthToken. 가입하면 이 소셜 계정이 새 계정에 붙는다 */
              signupToken: z.string(),
              email: z.string().nullable(),
              name: z.string().nullable(),
              /** 업체가 알려 준 이메일로 이미 가입한 계정이 있다(그 계정으로 로그인한 뒤 연동하게 안내) */
              emailTaken: z.boolean(),
            }),
          ]),
        },
      },
    },
    async (req, reply) => {
      h.limit(req, reply);
      const p = req.params.provider;
      const { profile } = await finish(req, reply, p, 'login', req.body);
      const u = await deps.db.anon(
        async (tx) =>
          rowsOf<{ user_id: string | null; totp_enabled: boolean; account_stamp: string | null; email_taken: boolean }>(
            await tx.execute(
              sql`select user_id, totp_enabled, account_stamp, email_taken
                    from app.auth_identity_lookup(${p}, ${profile.subject}, ${profile.email}::citext)`,
            ),
          )[0]!,
      );
      if (u.user_id && u.account_stamp) {
        if (u.totp_enabled) return h.mfaPending(u.user_id, u.account_stamp);
        return h.startSession(req, reply, u.user_id, u.account_stamp, `oauth_${p}`);
      }
      const iat = h.nowSec();
      const signupToken = signJwt(deps.jwtSecret, {
        use: 'oauth_signup',
        sub: profile.subject,
        prv: p,
        em: profile.email,
        nm: profile.name,
        iat,
        exp: iat + OAUTH_SIGNUP_TTL_SEC,
      });
      return {
        signupRequired: true as const,
        signupToken,
        email: profile.email,
        name: profile.name,
        emailTaken: u.email_taken,
      };
    },
  );

  r.post(
    '/oauth/:provider/link',
    {
      ...h.authed,
      schema: {
        operationId: 'oauthLink',
        tags: ['auth'],
        params: Params,
        body: Callback,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      const p = req.params.provider;
      const a = req.auth!;
      const { profile, sub, sid } = await finish(req, reply, p, 'link', req.body);
      // 연동을 시작한 그 사람·그 세션에서만 마친다
      if (sub !== a.sub || sid !== a.sid) throw STATE_INVALID();
      try {
        await deps.db.user(a.sub, (tx) => insertIdentity(tx, req, a.sub, p, profile.subject, profile.email));
      } catch (e) {
        const c = pgCause(e);
        if (c.code !== '23505') throw e;
        if (c.constraint === 'user_identity_user_id_provider_key')
          throw new HttpError(
            409,
            'oauth_already_linked',
            `이미 연동한 ${LABEL[p]} 계정이 있습니다. 연동을 해제한 뒤 다시 해 주세요.`,
          );
        throw new HttpError(409, 'oauth_identity_taken', `이 ${LABEL[p]} 계정은 다른 사용자에게 연동되어 있습니다.`);
      }
      return reply.status(204).send(null);
    },
  );

  r.get(
    '/oauth/identities',
    {
      ...h.authed,
      schema: {
        operationId: 'oauthIdentities',
        tags: ['auth'],
        response: {
          200: z.object({
            items: z.array(z.object({ provider: Provider, email: z.string().nullable(), linkedAt: z.string() })),
          }),
        },
      },
    },
    async (req) => {
      const rows = await deps.db.user(req.auth!.sub, async (tx) =>
        rowsOf<{ provider: OAuthProviderId; email: string | null; linked_at: string }>(
          await tx.execute(
            sql`select provider, email::text, linked_at::text from app.user_identity order by linked_at`,
          ),
        ),
      );
      return {
        items: rows.map((x) => ({
          provider: x.provider,
          email: x.email,
          linkedAt: new Date(x.linked_at).toISOString(),
        })),
      };
    },
  );

  r.delete(
    '/oauth/identities/:provider',
    {
      ...h.authed,
      schema: { operationId: 'oauthUnlink', tags: ['auth'], params: Params, response: { 204: z.null() } },
    },
    async (req, reply) => {
      const a = req.auth!;
      const p = req.params.provider;
      const gone = await deps.db.user(a.sub, async (tx) => {
        const n = rowsOf<{ id: string }>(
          await tx.execute(sql`delete from app.user_identity where provider = ${p} returning id`),
        ).length;
        if (n) await audit(tx, req, { action: 'oauth_unlink', actorId: a.sub, meta: { method: p } });
        return n > 0;
      });
      if (!gone) throw new HttpError(404, 'oauth_not_linked', `연동한 ${LABEL[p]} 계정이 없습니다.`);
      return reply.status(204).send(null);
    },
  );
}
