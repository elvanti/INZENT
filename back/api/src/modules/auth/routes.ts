// 인증 API(TASK-015). D-002a 이메일 가입·로그인·계정 복구, D-002b TOTP(선택, 켜면 필수), D-024 access·refresh.
// - access JWT 10분(본문으로 전달, 저장 안 함), refresh는 __Host-rt 쿠키(HttpOnly·Secure·SameSite=Strict, 14일)·1회용 회전
// - 쿠키만으로 동작하는 refresh·logout은 Origin 허용 목록 검사(CSRF, stack §7-1a)
// - 계정 존재를 드러내지 않는다: 로그인 실패는 한 가지 오류, 재설정 요청은 항상 202, 없는 계정도 같은 argon2 시간을 쓴다
import { randomBytes } from 'node:crypto';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  ACCESS_TTL_SEC,
  MFA_PENDING_TTL_SEC,
  PASSWORD_MIN,
  REFRESH_COOKIE,
  REFRESH_MAX_AGE_SEC,
  type AuthDeps,
} from '../../auth/config.js';
import {
  b64url,
  hashToken,
  matchTotp,
  newToken,
  newTotpSecret,
  otpauthUri,
  pepperHash,
  sha256,
} from '@inzent/server-core';
import { signJwt, verifyJwt, type AccessClaims } from '../../auth/jwt.js';
import { audit } from '../../audit.js';
import { enforce, ipBlockOf, ipOf, RateLimiter, RATE_RULES } from '../../rate-limit.js';
import { OrganizationService, SignupJoinIn, SignupOrgIn } from '../organization/index.js';
import { pgCause, rowsOf, type Tx } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { attachAfterSignup, registerOAuthRoutes, verifySignupToken } from './oauth.js';

const ARGON = { algorithm: 2 as const }; // Argon2id, 라이브러리 기본 비용(m=19456,t=2,p=1, OWASP 최소 권고 이상)
const Email = z.string().trim().toLowerCase().email().max(254);
const Password = z.string().min(PASSWORD_MIN).max(256);
const Code = z.string().regex(/^\d{6}$/);
const RecoveryCode = z.string().regex(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
const TokenOut = z.object({ accessToken: z.string(), expiresIn: z.number().int() });
const LoginOut = z.union([TokenOut, z.object({ mfaRequired: z.literal(true), mfaToken: z.string() })]);
/** 소셜 로그인에서 넘어온 가입(oauth.ts signupToken). 있으면 가입한 계정에 그 소셜 계정을 붙인다 */
const SignupBase = z.object({
  email: Email,
  password: Password,
  name: z.string().trim().min(1).max(50),
  oauthToken: z.string().max(4096).optional(),
});

const INVALID_LOGIN = () => new HttpError(401, 'invalid_credentials', '이메일 또는 비밀번호가 맞지 않습니다.');
const INVALID_CODE = () => new HttpError(401, 'invalid_code', '인증 코드가 맞지 않습니다.');
/** 활성 계정 행의 변경 표식(updated_at 마이크로초 문자열, DB 시계). 비활성·삭제면 null */
// FOR SHARE: 커밋 전인 비밀번호 재설정(app_user 행 갱신)이 있으면 끝날 때까지 기다렸다가 새 값을 읽는다(잠금 없이 읽으면 옛 표식을 보고 통과한다)
const accountStamp = async (tx: Tx, userId: string): Promise<string | null> =>
  rowsOf<{ s: string }>(
    await tx.execute(sql`select updated_at::text as s from app.app_user
                          where id = ${userId} and status = 'active' and deleted_at is null for share`),
  )[0]?.s ?? null;
/** DB 함수가 규칙으로 거부했는가(RAISE EXCEPTION = P0001, 문구 일부로 구분). 그 밖의 오류(연결 끊김 등)는 500으로 올린다 */
const dbRejected = (e: unknown, ...texts: string[]) =>
  pgCause(e).code === 'P0001' && texts.some((t) => (pgCause(e).message ?? '').includes(t));

function parseCookie(header: string | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=') || null;
  }
  return null;
}
const setRefreshCookie = (reply: FastifyReply, raw: string) =>
  reply.header(
    'set-cookie',
    `${REFRESH_COOKIE}=${raw}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${REFRESH_MAX_AGE_SEC}`,
  );
const clearRefreshCookie = (reply: FastifyReply) =>
  reply.header('set-cookie', `${REFRESH_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`);

/** 백업 코드 10개: XXXX-XXXX(base32 8자 = 40bit), 저장은 페퍼 HMAC. */
function newRecoveryCodes(): string[] {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  return Array.from({ length: 10 }, () => {
    const b = randomBytes(8);
    const s = Array.from(b, (x) => A[x & 31]).join('');
    return `${s.slice(0, 4)}-${s.slice(4)}`;
  });
}
const bytea = (b: Uint8Array) => sql`${Buffer.from(b)}::bytea`;
const byteaArray = (xs: Uint8Array[]) =>
  sql.raw(`array[${xs.map((x) => `'\\x${Buffer.from(x).toString('hex')}'::bytea`).join(',')}]::bytea[]`);

export function authRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const nowSec = () => Math.floor(now() / 1000);
  const limiter = new RateLimiter(now);
  const org = new OrganizationService(deps.db);
  const rules = { ...RATE_RULES, ...deps.rateRules };
  const DUMMY = argonHash(b64url(randomBytes(16)), ARGON); // 없는 계정도 같은 검증 시간

  const access = (s: {
    sub: string;
    sid: string;
    tid?: string | null;
    dev?: string | null;
    mfaAt: Date | string | null;
    amr: string | null;
  }) => {
    const iat = nowSec();
    const mfaAt = s.mfaAt ? Math.floor(new Date(s.mfaAt).getTime() / 1000) : null;
    const claims: AccessClaims = {
      use: 'access',
      sub: s.sub,
      sid: s.sid,
      tid: s.tid ?? null,
      dev: s.dev ?? null,
      mfa_at: mfaAt,
      amr: ['pwd', ...(s.amr ? [s.amr === 'totp' ? 'otp' : 'rec'] : [])],
      iat,
      exp: iat + ACCESS_TTL_SEC,
    };
    return { accessToken: signJwt(deps.jwtSecret, claims), expiresIn: ACCESS_TTL_SEC };
  };

  /** 비밀번호(·MFA) 검증을 마친 뒤 세션 + refresh 쿠키 + access */
  async function startSession(
    req: FastifyRequest,
    reply: FastifyReply,
    userId: string,
    mfaMethod: 'totp' | 'recovery_code' | null,
    /** 비밀번호를 확인한 그 행의 계정 표식. 세션을 만든 뒤에도 같아야 한다 */
    stamp: string,
    /** 감사 기록의 로그인 방법(소셜 로그인이면 oauth_<업체>). 없으면 MFA 방법 또는 password */
    via?: string,
  ) {
    const rt = newToken();
    const s = await deps.db.anon(async (tx) => {
      const rows = rowsOf<{ session_id: string }>(
        await tx.execute(
          sql`select session_id from app.auth_session_create(${userId}, ${bytea(rt.hash)}, ${mfaMethod}, ${req.ip}::inet, ${req.headers['user-agent'] ?? null})`,
        ),
      );
      await audit(tx, req, {
        action: 'login',
        actorId: userId,
        entityType: 'auth_session',
        entityId: rows[0]!.session_id,
        meta: { method: via ?? mfaMethod ?? 'password' },
      });
      return rows;
    });
    // 확인과 세션 생성은 다른 트랜잭션이다. 그 사이 비밀번호 재설정이 커밋됐으면(재설정은 그때 있던 세션만 폐기한다)
    // 방금 만든 세션을 폐기하고 거부한다. 이 확인 뒤에 커밋되는 재설정은 이 세션을 이미 보고 폐기한다
    const after = await deps.db.user(userId, (tx) => accountStamp(tx, userId));
    if (after !== stamp) {
      await deps.db.anon((tx) => tx.execute(sql`select app.auth_logout(${bytea(rt.hash)})`));
      throw new HttpError(401, mfaMethod ? 'mfa_expired' : 'invalid_credentials', '다시 로그인해 주세요.');
    }
    setRefreshCookie(reply, rt.raw);
    return access({ sub: userId, sid: s[0]!.session_id, mfaAt: mfaMethod ? new Date(now()) : null, amr: mfaMethod });
  }

  /** TOTP 를 켠 계정: 세션 대신 MFA 대기 토큰(비밀번호를 확인한 그 행의 표식을 품는다) */
  const mfaPending = (userId: string, uat: string) => {
    const iat = nowSec();
    return {
      mfaRequired: true as const,
      mfaToken: signJwt(deps.jwtSecret, { use: 'mfa', sub: userId, uat, iat, exp: iat + MFA_PENDING_TTL_SEC }),
    };
  };
  const oauthTokenOf = (t: string | undefined) => (t ? verifySignupToken(deps, t, nowSec()) : null);

  function assertOrigin(req: FastifyRequest) {
    const origin = req.headers.origin;
    if (!origin || !deps.allowedOrigins.includes(origin))
      throw new HttpError(403, 'origin_not_allowed', '허용되지 않은 출처입니다.');
  }

  /** 본인 TOTP 코드 확인 → 맞으면 스텝 기록, 틀리면 실패 횟수. 잠금이면 429. */
  async function checkTotp(
    tx: Tx,
    code: string,
    confirm: boolean,
    recoveryHashes: Uint8Array[] = [],
  ): Promise<boolean> {
    let m: { secret_kms_enc: Uint8Array; last_used_step: number | null; confirmed: boolean } | undefined;
    try {
      m = rowsOf<typeof m & object>(
        await tx.execute(sql`select secret_kms_enc, last_used_step, confirmed from app.totp_material()`),
      )[0];
    } catch (e) {
      if ((e as { cause?: { code?: string } }).cause?.code === 'P0002')
        throw new HttpError(429, 'totp_locked', '잠시 후 다시 시도해 주세요.');
      throw e;
    }
    if (!m || m.confirmed === confirm) return false; // 확정 단계와 사용 단계를 섞지 않는다
    const secret = await deps.keyProvider.decrypt('totp_secret', m.secret_kms_enc);
    const step = matchTotp(secret, code, now(), m.last_used_step === null ? null : Number(m.last_used_step));
    if (step === null) {
      await tx.execute(sql`select app.totp_reject()`);
      return false;
    }
    await tx.execute(sql`select app.totp_accept(${step}, ${confirm}, ${byteaArray(recoveryHashes)})`);
    return true;
  }

  return async (app) => {
    const authed = { preHandler: requireAccess(deps.jwtSecret, now, deps.db) };

    app.post(
      '/signup',
      {
        schema: {
          operationId: 'signup',
          tags: ['auth'],
          body: SignupBase,
          response: { 201: z.object({ userId: z.uuid(), tenantId: z.uuid() }) },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `signup:ip:${ipOf(req)}`, rule: rules.signupPerIp }]);
        const social = oauthTokenOf(req.body.oauthToken);
        const pw = await argonHash(req.body.password, ARGON);
        try {
          const r = await deps.db.anon(async (tx) =>
            rowsOf<{ user_id: string; tenant_id: string }>(
              await tx.execute(
                sql`select user_id, tenant_id from app.signup_solo(${req.body.email}, ${pw}, ${req.body.name})`,
              ),
            ),
          );
          if (social) await attachAfterSignup(deps, req, r[0]!.user_id, social);
          return reply.status(201).send({ userId: r[0]!.user_id, tenantId: r[0]!.tenant_id });
        } catch (e) {
          if ((e as { cause?: { code?: string } }).cause?.code === '23505')
            throw new HttpError(409, 'email_taken', '이미 가입된 이메일입니다.');
          throw e;
        }
      },
    );

    // 조직 만들기 가입: 가입자가 대표가 되고 조직 코드가 생긴다(개인 조직은 만들지 않는다)
    app.post(
      '/signup/org',
      {
        schema: {
          operationId: 'signupOrg',
          tags: ['auth'],
          body: SignupBase.extend(SignupOrgIn.shape),
          response: { 201: z.object({ userId: z.uuid(), tenantId: z.uuid(), joinCode: z.string() }) },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `signup:ip:${ipOf(req)}`, rule: rules.signupPerIp }]);
        const social = oauthTokenOf(req.body.oauthToken);
        const pw = await argonHash(req.body.password, ARGON);
        const b = req.body;
        const out = await org.signupOrg(b.email, pw, b.name, b.orgName);
        if (social) await attachAfterSignup(deps, req, out.userId, social);
        return reply.status(201).send(out);
      },
    );

    // 조직 참여 가입(조직 코드·가입 링크): 승인 대기 구성원으로만 들어간다(대표·관리자·그 팀 팀장이 승인)
    app.post(
      '/signup/join',
      {
        schema: {
          operationId: 'signupJoin',
          tags: ['auth'],
          body: SignupBase.extend(SignupJoinIn.shape),
          response: { 201: z.object({ userId: z.uuid(), tenantId: z.uuid() }) },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `join-signup:ip:${ipOf(req)}`, rule: rules.joinSignupPerIp }]);
        const social = oauthTokenOf(req.body.oauthToken);
        const pw = await argonHash(req.body.password, ARGON);
        const b = req.body;
        const out = await org.signupJoin(req, b.email, pw, b.name, b.code, b.teamId ?? null, b.parentUserId ?? null);
        if (social) await attachAfterSignup(deps, req, out.userId, social);
        return reply.status(201).send(out);
      },
    );

    app.post(
      '/login',
      {
        schema: {
          operationId: 'login',
          tags: ['auth'],
          body: z.object({ email: Email, password: z.string().min(1).max(256) }),
          response: { 200: LoginOut },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [
          { key: `login:ip:${ipOf(req)}`, rule: rules.loginPerIp },
          { key: `login:ipblock:${ipBlockOf(ipOf(req))}`, rule: rules.loginPerIpBlock },
          { key: `login:email:${req.body.email}`, rule: rules.loginPerEmail },
        ]);
        const rows = await deps.db.anon(async (tx) =>
          rowsOf<{ user_id: string; password_hash: string; totp_enabled: boolean; account_stamp: string }>(
            await tx.execute(
              sql`select user_id, password_hash, totp_enabled, account_stamp from app.auth_login_lookup(${req.body.email})`,
            ),
          ),
        );
        const u = rows[0];
        const ok = await argonVerify(u?.password_hash ?? (await DUMMY), req.body.password).catch(() => false);
        if (!u || !ok) {
          await deps.db.anon((tx) =>
            audit(tx, req, {
              action: 'login_failed',
              actorId: u?.user_id ?? null,
              meta: { reason: u ? 'password' : 'unknown_account' },
            }),
          );
          throw INVALID_LOGIN();
        }
        // 비밀번호를 확인한 그 행의 표식(따로 읽으면 그 사이 재설정이 끼어 재설정 뒤 표식이 들어간다)
        if (u.totp_enabled) return mfaPending(u.user_id, u.account_stamp);
        return startSession(req, reply, u.user_id, null, u.account_stamp);
      },
    );

    app.post(
      '/login/mfa',
      {
        schema: {
          operationId: 'loginMfa',
          tags: ['auth'],
          body: z
            .object({ mfaToken: z.string(), code: Code.optional(), recoveryCode: RecoveryCode.optional() })
            .refine((b) => !!b.code !== !!b.recoveryCode, 'code 또는 recoveryCode 하나'),
          response: { 200: TokenOut },
        },
      },
      async (req, reply) => {
        const p = verifyJwt(deps.jwtSecret, req.body.mfaToken, 'mfa', nowSec());
        if (!p) throw new HttpError(401, 'mfa_expired', '다시 로그인해 주세요.');
        // TOTP 실패 잠금(DB 5회)과 별개로, 백업 코드 대입을 계정 단위로 묶는다
        enforce(limiter, reply, [
          { key: `login:ip:${ipOf(req)}`, rule: rules.loginPerIp },
          { key: `login:ipblock:${ipBlockOf(ipOf(req))}`, rule: rules.loginPerIpBlock },
          { key: `mfa:user:${p.sub}`, rule: rules.loginPerEmail },
        ]);
        const method = req.body.code ? ('totp' as const) : ('recovery_code' as const);
        const ok = await deps.db.user(p.sub, async (tx) => {
          // 토큰 발급 뒤 계정 행이 바뀌었으면(비밀번호 재설정은 updated_at 을 갱신) 또는 비활성이면 이 MFA 대기 토큰은 무효.
          // 재설정 전에 받은 토큰으로 재설정 뒤 세션을 만드는 것을 막는다. TOTP 시도를 쓰기 전에 거부한다
          const stamp = await accountStamp(tx, p.sub);
          if (!stamp || stamp !== p.uat) return 'stale' as const;
          const good = req.body.code
            ? await checkTotp(tx, req.body.code, false)
            : rowsOf<{ ok: boolean }>(
                await tx.execute(
                  sql`select app.mfa_recovery_code_use(${bytea(pepperHash(deps.pepper, req.body.recoveryCode!))}) ok`,
                ),
              )[0]!.ok;
          if (!good) await audit(tx, req, { action: 'login_failed', actorId: p.sub, meta: { reason: method } });
          else if (method === 'recovery_code') await audit(tx, req, { action: 'mfa_recovery_used', actorId: p.sub });
          return good;
        });
        if (ok === 'stale') throw new HttpError(401, 'mfa_expired', '다시 로그인해 주세요.');
        if (!ok) throw INVALID_CODE();
        return startSession(req, reply, p.sub, method, p.uat!);
      },
    );

    app.post(
      '/refresh',
      {
        schema: {
          operationId: 'refresh',
          tags: ['auth'],
          response: { 200: TokenOut.extend({ userId: z.uuid(), activeTenantId: z.uuid().nullable() }) },
        },
      },
      async (req, reply) => {
        assertOrigin(req);
        const raw = parseCookie(req.headers.cookie, REFRESH_COOKIE);
        if (!raw) throw new HttpError(401, 'unauthorized', '로그인이 필요합니다.');
        const next = newToken();
        let r:
          | {
              outcome: string;
              session_id: string;
              user_id: string;
              active_tenant_id: string | null;
              device_key_id: string | null;
              mfa_verified_at: string | null;
              mfa_method: string | null;
            }
          | undefined;
        try {
          r = await deps.db.anon(
            async (tx) =>
              rowsOf<NonNullable<typeof r>>(
                await tx.execute(
                  sql`select outcome, session_id, user_id, active_tenant_id, device_key_id, mfa_verified_at, mfa_method
                      from app.auth_refresh_rotate(${bytea(hashToken(raw))}, ${bytea(next.hash)})`,
                ),
              )[0],
          );
        } catch (e) {
          // DB 장애로 쿠키를 지우면 멀쩡한 세션이 로그아웃된다 — 거부된 토큰일 때만 지운다
          if (!dbRejected(e, 'refresh not accepted')) throw e;
          clearRefreshCookie(reply);
          throw new HttpError(401, 'unauthorized', '다시 로그인해 주세요.');
        }
        if (r!.outcome === 'superseded')
          throw new HttpError(409, 'refresh_superseded', '다른 탭에서 이미 갱신했습니다. 다시 시도해 주세요.');
        if (r!.outcome !== 'rotated') {
          await deps.db.anon((tx) =>
            audit(tx, req, {
              action: 'refresh_reuse_detected',
              actorId: r!.user_id,
              entityType: 'auth_session',
              entityId: r!.session_id,
            }),
          );
          clearRefreshCookie(reply);
          throw new HttpError(401, 'session_revoked', '보안을 위해 로그아웃되었습니다. 다시 로그인해 주세요.');
        }
        setRefreshCookie(reply, next.raw);
        return {
          userId: r!.user_id,
          activeTenantId: r!.active_tenant_id,
          ...access({
            sub: r!.user_id,
            sid: r!.session_id,
            tid: r!.active_tenant_id,
            dev: r!.device_key_id,
            mfaAt: r!.mfa_verified_at,
            amr: r!.mfa_method,
          }),
        };
      },
    );

    app.post(
      '/logout',
      { schema: { operationId: 'logout', tags: ['auth'], response: { 204: z.null() } } },
      async (req, reply) => {
        assertOrigin(req);
        const raw = parseCookie(req.headers.cookie, REFRESH_COOKIE);
        if (raw) await deps.db.anon((tx) => tx.execute(sql`select app.auth_logout(${bytea(hashToken(raw))})`));
        clearRefreshCookie(reply);
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/password-reset/request',
      {
        schema: {
          operationId: 'passwordResetRequest',
          tags: ['auth'],
          body: z.object({ email: Email }),
          response: { 202: z.null() },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [
          { key: `reset:ip:${ipOf(req)}`, rule: rules.resetPerIp },
          { key: `reset:email:${req.body.email}`, rule: rules.resetPerEmail },
        ]);
        const t = newToken();
        const sent = await deps.db.anon(async (tx) => {
          const ok = rowsOf<{ ok: boolean }>(
            await tx.execute(
              sql`select app.password_reset_request(${req.body.email}, ${bytea(t.hash)}, ${req.ip}::inet) ok`,
            ),
          )[0]!.ok;
          await audit(tx, req, { action: 'password_reset_request', meta: { outcome: ok ? 'sent' : 'no_account' } });
          return ok;
        });
        // 계정 열거 방지(R42-M1): 발송을 응답과 분리한다. 계정 유무·발송 성공/실패/지연과 무관하게 같은 202 를 바로 돌려준다.
        // 실패는 경고 로그만(수신자·토큰·오류 원문 없이 코드만). 한계: 응답 뒤 프로세스가 종료되면 진행 중인 발송은 유실된다
        // (사용자는 재요청한다). 영속 재시도가 필요해지면 outbox 생산자+처리기로 옮긴다(R46).
        if (sent)
          void deps.mailer
            .send({
              to: req.body.email,
              subject: '[보존] 비밀번호 재설정',
              text: `아래 링크는 30분 동안 한 번만 쓸 수 있습니다.\n${deps.webBaseUrl}/reset-password#token=${t.raw}\n요청하지 않았다면 이 메일을 무시하세요. 비밀번호를 바꿔도 암호화된 고객 정보와 TOTP는 그대로입니다.`,
            })
            .catch((e: unknown) =>
              req.log.warn(
                { mailErrorCode: (e as { code?: unknown })?.code ?? 'unknown' },
                'password reset mail failed',
              ),
            );
        return reply.status(202).send(null);
      },
    );

    app.post(
      '/password-reset/confirm',
      {
        schema: {
          operationId: 'passwordResetConfirm',
          tags: ['auth'],
          body: z.object({ token: z.string().min(20).max(100), password: Password }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `reset-confirm:ip:${ipOf(req)}`, rule: rules.resetConfirmPerIp }]);
        const pw = await argonHash(req.body.password, ARGON);
        try {
          await deps.db.anon(async (tx) => {
            const u = rowsOf<{ u: string }>(
              await tx.execute(sql`select app.password_reset_consume(${bytea(hashToken(req.body.token))}, ${pw}) u`),
            )[0]!.u;
            await audit(tx, req, { action: 'password_reset', actorId: u });
          });
        } catch (e) {
          if (!dbRejected(e, 'reset not accepted')) throw e;
          throw new HttpError(400, 'reset_invalid', '재설정 링크가 만료되었거나 이미 사용되었습니다.');
        }
        return reply.status(204).send(null);
      },
    );

    app.post(
      '/totp/setup',
      {
        ...authed,
        schema: {
          operationId: 'totpSetup',
          tags: ['auth'],
          response: { 200: z.object({ secret: z.string(), otpauthUri: z.string() }) },
        },
      },
      async (req) => {
        const secret = newTotpSecret();
        const enc = await deps.keyProvider.encrypt('totp_secret', secret);
        const email = await deps.db.user(req.auth!.sub, async (tx) => {
          try {
            await tx.execute(sql`select app.totp_begin(${bytea(enc)}, ${deps.totpKmsKeyVersion}::smallint)`);
          } catch (e) {
            if (!dbRejected(e, 'totp already enabled', 'reset requires admin one-time code')) throw e;
            throw new HttpError(409, 'totp_already_enabled', '이미 2단계 인증을 사용 중입니다.');
          }
          return rowsOf<{ email: string }>(
            await tx.execute(sql`select email::text from app.app_user where id = ${req.auth!.sub}`),
          )[0]!.email;
        });
        const uri = otpauthUri(secret, email);
        return { secret: new URL(uri).searchParams.get('secret')!, otpauthUri: uri };
      },
    );

    app.post(
      '/totp/confirm',
      {
        ...authed,
        schema: {
          operationId: 'totpConfirm',
          tags: ['auth'],
          body: z.object({ code: Code }),
          response: { 200: z.object({ recoveryCodes: z.array(z.string()).length(10) }) },
        },
      },
      async (req) => {
        const codes = newRecoveryCodes();
        const ok = await deps.db.user(req.auth!.sub, async (tx) => {
          const good = await checkTotp(
            tx,
            req.body.code,
            true,
            codes.map((c) => pepperHash(deps.pepper, c)),
          );
          if (good) await audit(tx, req, { action: 'totp_enroll', actorId: req.auth!.sub });
          return good;
        });
        if (!ok) throw INVALID_CODE();
        return { recoveryCodes: codes };
      },
    );

    app.post(
      '/totp/verify',
      {
        ...authed,
        schema: {
          operationId: 'totpStepUp',
          tags: ['auth'],
          body: z.object({ code: Code }),
          response: { 200: TokenOut },
        },
      },
      async (req) => {
        const a = req.auth!;
        const at = await deps.db.user(a.sub, async (tx) => {
          if (!(await checkTotp(tx, req.body.code, false))) {
            await audit(tx, req, {
              action: 'step_up_failed',
              actorId: a.sub,
              entityType: 'auth_session',
              entityId: a.sid,
            });
            return null;
          }
          const mfaAt = rowsOf<{ at: string }>(
            await tx.execute(sql`select app.auth_session_mfa(${a.sid}, 'totp') at`),
          )[0]!.at;
          await audit(tx, req, {
            action: 'step_up',
            actorId: a.sub,
            entityType: 'auth_session',
            entityId: a.sid,
            meta: { method: 'totp' },
          });
          return mfaAt;
        });
        if (!at) throw INVALID_CODE();
        // mfa_at은 앱 시계로(로그인과 같음) — DB 시계를 쓰면 시계 차이만큼 신선도가 늘거나 줄어든다
        return access({ sub: a.sub, sid: a.sid, tid: a.tid, dev: a.dev, mfaAt: new Date(now()), amr: 'totp' });
      },
    );

    app.post(
      '/invitations/accept',
      {
        ...authed,
        schema: {
          operationId: 'acceptInvitation',
          tags: ['auth'],
          body: z.object({ token: z.string().min(20).max(100) }),
          response: { 200: z.object({ tenantId: z.uuid() }) },
        },
      },
      async (req) => {
        try {
          const r = await deps.db.user(req.auth!.sub, async (tx) =>
            rowsOf<{ tenant_id: string }>(
              await tx.execute(sql`select tenant_id from app.accept_invitation(${bytea(sha256(req.body.token))})`),
            ),
          );
          return { tenantId: r[0]!.tenant_id };
        } catch (e) {
          // 23505: 같은 사람이 동시에 두 번 수락한 경합(구성원 행 중복)
          if (!dbRejected(e, 'invitation not acceptable') && pgCause(e).code !== '23505') throw e;
          throw new HttpError(400, 'invitation_invalid', '초대가 만료되었거나 사용할 수 없습니다.');
        }
      },
    );

    registerOAuthRoutes(app, deps, {
      nowSec,
      assertOrigin,
      authed,
      parseCookie,
      limit: (req, reply) =>
        enforce(limiter, reply, [
          { key: `login:ip:${ipOf(req)}`, rule: rules.loginPerIp },
          { key: `login:ipblock:${ipBlockOf(ipOf(req))}`, rule: rules.loginPerIpBlock },
        ]),
      startSession: (req, reply, userId, stamp, via) => startSession(req, reply, userId, null, stamp, via),
      mfaPending,
    });
  };
}
