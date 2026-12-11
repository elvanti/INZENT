// 내부 작업자 도구 API. 경로는 접두사 없이 /v1/... (앞단이 /internal-api 를 뗀다).
// 인증: 설정 토큰(jobs operator:add) → 비밀번호·TOTP 등록 → 로그인(비밀번호 → MFA) → access 토큰(30분, 브라우저 메모리에만).
// 요청마다 계정이 아직 active 인지 DB 로 본다(jobs operator:disable 가 바로 먹게).
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import {
  b64url,
  hashToken,
  LocalKeyProvider,
  matchTotp,
  newTotpSecret,
  otpauthUri,
  RateLimiter,
  signHs256,
  verifyHs256,
  type BaseClaims,
  type FormPdfStore,
  type RateRule,
} from '@inzent/server-core';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Db, Sql } from './db.js';
import { registerCouponRoutes } from './coupons.js';
import { registerEditRoutes } from './edit.js';

export interface AppDeps {
  db: Db;
  jwtSecret: Uint8Array;
  totpKey: Uint8Array;
  allowedOrigin: string;
  formPdf: FormPdfStore;
  trustProxyCidrs?: readonly string[];
  now?: () => number;
  logger?: boolean;
}

export const ACCESS_TTL_SEC = 30 * 60;
export const MFA_TTL_SEC = 5 * 60;
const ARGON = { algorithm: 2 as const };
export const RATE: Record<
  'loginPerIp' | 'loginPerEmail' | 'mfaPerOperator' | 'setupPerIp' | 'editPerOperator',
  RateRule
> = {
  loginPerIp: { max: 50, windowSec: 15 * 60 },
  loginPerEmail: { max: 10, windowSec: 15 * 60 },
  mfaPerOperator: { max: 10, windowSec: 15 * 60 },
  setupPerIp: { max: 20, windowSec: 60 * 60 },
  // 편집 저장은 자주 일어난다(편집기 자동 저장). 잘못된 스크립트가 쏟아붓는 것만 막는다
  editPerOperator: { max: 600, windowSec: 15 * 60 },
};

export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
    /** 검증 문제 목록(편집·게시 거절 사유) */
    readonly issues?: string[],
  ) {
    super(message);
  }
}
const unauthorized = () => new HttpError(401, 'unauthorized', '다시 로그인해 주세요.');
const badCredentials = () => new HttpError(401, 'invalid_credentials', '이메일·비밀번호·인증 코드를 확인해 주세요.');
// 맞는 코드지만 이미 썼다(같은 30초 안에 설정·로그인·게시를 이어 할 때). 다음 코드를 기다리라고 알려 준다
const codeUsed = () =>
  new HttpError(400, 'code_used', '방금 쓴 인증 코드입니다. 인증 앱에 새 코드가 나오면 넣어 주세요.');
const badSetup = () =>
  new HttpError(400, 'invalid_setup_token', '설정 링크가 맞지 않거나 만료되었습니다. 관리자에게 다시 요청해 주세요.');

interface AccessClaims extends BaseClaims {
  use: 'op_access';
}
interface MfaClaims extends BaseClaims {
  use: 'op_mfa';
}
interface Operator {
  id: string;
  email: string;
  name: string;
}

const SHA = /^[0-9a-f]{64}$/;
const Password = z.string().min(12, '비밀번호는 12자 이상').max(256);
const Code = z.string().regex(/^\d{6}$/, '인증 코드 6자리');

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const now = deps.now ?? Date.now;
  const nowSec = () => Math.floor(now() / 1000);
  const keys = new LocalKeyProvider(deps.totpKey);
  /** 인증 코드 판정: 맞으면 쓴 step, 맞지만 이미 쓴 코드면 'used', 아니면 null */
  const checkCode = (secret: Uint8Array, code: string, last: number | null): number | 'used' | null => {
    const step = matchTotp(secret, code, now(), last);
    if (step !== null) return step;
    return last !== null && matchTotp(secret, code, now(), null) !== null ? 'used' : null;
  };
  const session = (op: Operator) => {
    const t = nowSec();
    return {
      accessToken: signHs256(deps.jwtSecret, { use: 'op_access', sub: op.id, iat: t, exp: t + ACCESS_TTL_SEC }),
      expiresIn: ACCESS_TTL_SEC,
      operator: op,
    };
  };
  const limiter = new RateLimiter(now);
  const dummy = argonHash(b64url(newTotpSecret()), ARGON); // 없는 계정도 같은 검증 시간
  const app = Fastify({
    logger: deps.logger ?? false,
    trustProxy: deps.trustProxyCidrs?.length ? [...deps.trustProxyCidrs] : false,
    bodyLimit: 64 * 1024,
  });

  const limit = (reply: FastifyReply | undefined, key: string, rule: RateRule) => {
    const wait = limiter.take(key, rule);
    if (wait !== null) {
      void reply?.header('retry-after', String(wait));
      throw new HttpError(429, 'rate_limited', '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.');
    }
  };
  const event = (q: Sql, req: FastifyRequest, operatorId: string | null, action: string, detail: object = {}) =>
    q.query(`insert into app.operator_event (operator_id, action, detail, ip) values ($1, $2, $3, $4)`, [
      operatorId,
      action,
      JSON.stringify(detail),
      req.ip,
    ]);

  // 출처: 내부 도구 주소 하나만. 다른 출처에서 온 브라우저 요청은 처리 전에 거절한다
  app.addHook('onRequest', async (req, reply) => {
    void reply.headers({
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    });
    const origin = req.headers.origin;
    if (origin === undefined) return;
    if (origin !== deps.allowedOrigin) throw new HttpError(403, 'origin_not_allowed', '허용되지 않은 출처입니다.');
    void reply.headers({ 'access-control-allow-origin': origin, vary: 'Origin' });
    if (req.method === 'OPTIONS') {
      void reply
        .headers({
          'access-control-allow-methods': 'GET, POST, DELETE',
          'access-control-allow-headers': 'authorization, content-type',
          'access-control-max-age': '600',
        })
        .code(204)
        .send();
    }
  });
  app.options('/*', async () => undefined);

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof HttpError)
      return reply
        .code(err.statusCode)
        .send({ error: err.code, message: err.message, ...(err.issues ? { issues: err.issues } : {}) });
    if (err instanceof z.ZodError)
      return reply.code(400).send({ error: 'bad_request', message: err.issues.map((i) => i.message).join(', ') });
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500)
      return reply.code(status).send({ error: 'bad_request', message: '요청 형식 오류' });
    req.log.error({ err }, 'unhandled');
    return reply.code(500).send({ error: 'internal', message: '서버 오류' });
  });

  /** access 토큰 확인 + 계정이 지금도 active 인지 */
  const authed = async (req: FastifyRequest, q: Sql): Promise<Operator> => {
    const h = req.headers.authorization;
    const c = h?.startsWith('Bearer ')
      ? verifyHs256<AccessClaims>(deps.jwtSecret, h.slice(7), 'op_access', nowSec())
      : null;
    if (!c) throw unauthorized();
    const r = await q.query<Operator>(
      `select id, email::text, name from app.operator_account where id = $1 and status = 'active'`,
      [c.sub],
    );
    if (!r.rows[0]) throw unauthorized();
    return r.rows[0];
  };
  const read = <T>(req: FastifyRequest, fn: (q: Sql, op: Operator) => Promise<T>) =>
    deps.db.tx(async (q) => fn(q, await authed(req, q)));

  app.get('/health', async () => ({ ok: true }));

  // ── 첫 설정 ──
  const pendingByToken = async (q: Sql, token: string) => {
    const r = await q.query<{ id: string; email: string; totp_secret_enc: Uint8Array | null }>(
      `select id, email::text, totp_secret_enc from app.operator_account
        where setup_token_hash = $1 and status = 'pending' and setup_expires_at > now() for no key update`,
      [hashToken(token)],
    );
    if (!r.rows[0]) throw badSetup();
    return r.rows[0];
  };

  app.post('/v1/setup/password', async (req, reply) => {
    limit(reply, `setup:${req.ip}`, RATE.setupPerIp);
    const body = z.object({ token: z.string().min(1).max(200), password: Password }).parse(req.body);
    const pw = await argonHash(body.password, ARGON);
    const secret = newTotpSecret();
    const enc = await keys.encrypt('totp_secret', secret);
    return deps.db.tx(async (q) => {
      const op = await pendingByToken(q, body.token);
      await q.query(
        `update app.operator_account set password_hash = $2, totp_secret_enc = $3, totp_last_step = null where id = $1`,
        [op.id, pw, Buffer.from(enc)],
      );
      await event(q, req, op.id, 'setup.password');
      return { otpauthUri: otpauthUri(secret, op.email, 'inzent-internal') };
    });
  });

  app.post('/v1/setup/confirm', async (req, reply) => {
    limit(reply, `setup:${req.ip}`, RATE.setupPerIp);
    const body = z.object({ token: z.string().min(1).max(200), code: Code }).parse(req.body);
    return deps.db.tx(async (q) => {
      const op = await pendingByToken(q, body.token);
      if (!op.totp_secret_enc) throw badSetup();
      const step = matchTotp(await keys.decrypt('totp_secret', op.totp_secret_enc), body.code, now(), null);
      if (step === null) throw new HttpError(400, 'invalid_code', '인증 코드가 맞지 않습니다.');
      const r = await q.query<Operator>(
        `update app.operator_account set status = 'active', setup_token_hash = null, setup_expires_at = null, totp_last_step = $2
          where id = $1 returning id, email::text, name`,
        [op.id, step],
      );
      await event(q, req, op.id, 'setup.done');
      // 설정 링크(일회성)와 인증 코드를 방금 확인했으니 바로 로그인시킨다(같은 코드로 다시 로그인하면 재사용으로 걸린다)
      return { ok: true, ...session(r.rows[0]!) };
    });
  });

  // ── 로그인 ──
  app.post('/v1/login', async (req, reply) => {
    const body = z.object({ email: z.string().min(3).max(254), password: z.string().min(1).max(256) }).parse(req.body);
    const email = body.email.trim().toLowerCase();
    limit(reply, `login-ip:${req.ip}`, RATE.loginPerIp);
    limit(reply, `login-email:${email}`, RATE.loginPerEmail);
    const op = await deps.db.tx(async (q) => {
      const r = await q.query<{ id: string; password_hash: string | null }>(
        `select id, password_hash from app.operator_account where email = $1 and status = 'active'`,
        [email],
      );
      return r.rows[0];
    });
    const ok = await argonVerify(op?.password_hash ?? (await dummy), body.password).catch(() => false);
    if (!op || !ok) {
      await deps.db.tx((q) => event(q, req, op?.id ?? null, 'login.fail'));
      throw badCredentials();
    }
    const t = nowSec();
    return { mfaToken: signHs256(deps.jwtSecret, { use: 'op_mfa', sub: op.id, iat: t, exp: t + MFA_TTL_SEC }) };
  });

  app.post('/v1/login/mfa', async (req, reply) => {
    const body = z.object({ mfaToken: z.string().min(1).max(2000), code: Code }).parse(req.body);
    const c = verifyHs256<MfaClaims>(deps.jwtSecret, body.mfaToken, 'op_mfa', nowSec());
    if (!c) throw unauthorized();
    limit(reply, `mfa:${c.sub}`, RATE.mfaPerOperator);
    const op = await deps.db.tx(async (q) => {
      const r = await q.query<Operator & { totp_secret_enc: Uint8Array; totp_last_step: string | null }>(
        `select id, email::text, name, totp_secret_enc, totp_last_step from app.operator_account
          where id = $1 and status = 'active' for no key update`,
        [c.sub],
      );
      const row = r.rows[0];
      if (!row) throw unauthorized();
      const last = row.totp_last_step === null ? null : Number(row.totp_last_step);
      const step = checkCode(await keys.decrypt('totp_secret', row.totp_secret_enc), body.code, last);
      if (step === 'used') return 'used' as const;
      if (step === null) return null;
      await q.query(`update app.operator_account set totp_last_step = $2 where id = $1`, [row.id, step]);
      await event(q, req, row.id, 'login.ok');
      return { id: row.id, email: row.email, name: row.name };
    });
    if (!op || op === 'used') {
      await deps.db.tx((q) => event(q, req, c.sub, 'login.mfa_fail'));
      throw op === 'used' ? codeUsed() : badCredentials();
    }
    return session(op);
  });

  app.get('/v1/me', (req) => read(req, async (_q, op) => op));

  // ── 열람(읽기 전용) ──
  app.get('/v1/insurers', (req) =>
    read(req, async (q) => {
      const r = await q.query(`select id, code, name, short_name as "shortName", active from ref.insurer order by id`);
      return { insurers: r.rows };
    }),
  );

  app.get('/v1/tags', (req) =>
    read(req, async (q) => {
      const r = await q.query(`select id, grp as "group", key, label from ref.form_tag order by grp, key`);
      return { tags: r.rows };
    }),
  );

  app.get('/v1/documents', (req) => {
    const { tag } = z
      .object({
        tag: z
          .string()
          .regex(/^[a-z][a-z0-9_]*:[a-z0-9][a-z0-9_]*$/)
          .optional(),
      })
      .parse(req.query);
    return read(req, async (q) => {
      const r = await q.query(
        `select encode(d.sha256, 'hex') as sha256, d.title, d.insurer_id as "insurerId", d.byte_size as bytes,
                coalesce((select array_agg(t.grp || ':' || t.key order by t.grp, t.key)
                            from ref.form_document_tag dt join ref.form_tag t on t.id = dt.tag_id where dt.sha256 = d.sha256), '{}') as tags,
                (select count(*)::int from ref.claim_form_layout l where l.base_pdf_sha256 = d.sha256) as "layoutCount"
           from ref.form_document d
          where $1::text is null or exists (
                  select 1 from ref.form_document_tag dt join ref.form_tag t on t.id = dt.tag_id
                   where dt.sha256 = d.sha256 and t.grp || ':' || t.key = $1)
          order by d.title`,
        [tag ?? null],
      );
      return { documents: r.rows };
    });
  });

  app.get('/v1/documents/:sha/pdf', async (req, reply) => {
    const { sha } = z.object({ sha: z.string().regex(SHA) }).parse(req.params);
    await read(req, async () => undefined);
    const body = await deps.formPdf.get(sha);
    if (!body) throw new HttpError(404, 'not_found', '원본 양식 PDF 가 없습니다.');
    return reply.type('application/pdf').send(Buffer.from(body));
  });

  app.get('/v1/templates', (req) =>
    read(req, async (q) => {
      const r = await q.query(
        `select t.id, t.line, t.version, t.status, t.published_at as "publishedAt",
                (select count(*)::int from ref.claim_form_layout l where l.template_id = t.id) as "layoutCount"
           from ref.claim_template t order by t.line, t.version`,
      );
      return { templates: r.rows };
    }),
  );

  app.get('/v1/templates/:id', (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return read(req, async (q) => {
      const r = await q.query(
        `select id, line, version, status, published_at as "publishedAt", schema from ref.claim_template where id = $1`,
        [id],
      );
      if (!r.rows[0]) throw new HttpError(404, 'not_found', '템플릿이 없습니다.');
      return r.rows[0];
    });
  });

  const LAYOUT_COLS = `l.id, l.template_id as "templateId", l.insurer_id as "insurerId", l.version, l.status,
    encode(l.base_pdf_sha256, 'hex') as "basePdfSha256", jsonb_array_length(l.field_map) as "fieldCount"`;

  app.get('/v1/layouts', (req) => {
    const f = z
      .object({ templateId: z.uuid().optional(), insurerId: z.coerce.number().int().optional() })
      .parse(req.query);
    return read(req, async (q) => {
      const r = await q.query(
        `select ${LAYOUT_COLS} from ref.claim_form_layout l
          where ($1::uuid is null or l.template_id = $1) and ($2::int is null or l.insurer_id = $2)
          order by l.template_id, l.insurer_id nulls first, l.version`,
        [f.templateId ?? null, f.insurerId ?? null],
      );
      return { layouts: r.rows };
    });
  });

  app.get('/v1/layouts/:id', (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return read(req, async (q) => {
      const r = await q.query(
        `select ${LAYOUT_COLS}, l.field_map as "fieldMap" from ref.claim_form_layout l where l.id = $1`,
        [id],
      );
      if (!r.rows[0]) throw new HttpError(404, 'not_found', '배치가 없습니다.');
      return r.rows[0];
    });
  });

  // 게시처럼 되돌리기 어려운 일 앞에서 인증 코드를 한 번 더 받는다(같은 코드 재사용 거부)
  const confirmCode = async (q: Sql, req: FastifyRequest, operatorId: string, code: string) => {
    const r = await q.query<{ totp_secret_enc: Uint8Array; totp_last_step: string | null }>(
      `select totp_secret_enc, totp_last_step from app.operator_account where id = $1 and status = 'active' for no key update`,
      [operatorId],
    );
    const row = r.rows[0];
    if (!row) throw unauthorized();
    const last = row.totp_last_step === null ? null : Number(row.totp_last_step);
    const step = checkCode(await keys.decrypt('totp_secret', row.totp_secret_enc), code, last);
    if (step === 'used') throw codeUsed();
    if (step === null) throw new HttpError(400, 'invalid_code', '인증 코드가 맞지 않습니다.');
    await q.query(`update app.operator_account set totp_last_step = $2 where id = $1`, [operatorId, step]);
  };

  registerEditRoutes(app, {
    formPdf: deps.formPdf,
    write: (req, fn) =>
      deps.db.tx(async (q) => {
        const op = await authed(req, q);
        limit(undefined, `edit:${op.id}`, RATE.editPerOperator);
        return fn(q, op);
      }),
    event: (q, req, operatorId, action, detail) => event(q, req, operatorId, action, detail),
    confirmCode,
    error: (status, code, message, issues) => new HttpError(status, code, message, issues),
  });

  registerCouponRoutes(app, {
    read,
    write: (req, fn) =>
      deps.db.tx(async (q) => {
        const op = await authed(req, q);
        limit(undefined, `edit:${op.id}`, RATE.editPerOperator);
        return fn(q, op);
      }),
    event: (q, req, operatorId, action, detail) => event(q, req, operatorId, action, detail),
    error: (status, code, message) => new HttpError(status, code, message),
  });

  return app;
}
