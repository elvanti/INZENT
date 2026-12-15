// 설계사 프로필·모바일 명함·보험사별 사번(0079, 2026-12-15 사용자 결정).
// 본인 것만 읽고 쓴다(DB 정책 self_only). 이름·이메일은 계정 것을 보여 주기만 한다.
// 사진은 공개 사진이라 암호화하지 않는다: 브라우저가 줄인 작은 이미지를 base64 로 받아 형식(앞 바이트)을 확인해 둔다.
// 명함(/v1/public/cards/:slug, 로그인 없음): DEFINER 함수 app.planner_card 로 그 사람 명함 칸만, IP별 속도 제한.
import { randomBytes } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { pgCause, rowsOf, type Tx } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { requireTenant } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter } from '../../rate-limit.js';

function mapDbError(e: unknown): never {
  const c = pgCause(e).code;
  if (c === '23503' || c === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

export const PHOTO_MAX_BYTES = 300_000;
const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
/** 형식마다 파일 앞 바이트(다른 내용을 이미지라고 속여 올리지 못하게) */
const MAGIC: Record<(typeof PHOTO_MIMES)[number], (b: Buffer) => boolean> = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  'image/webp': (b) =>
    b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
};

/** 전화·팩스: 하이픈·공백은 빼고 숫자 8~12자리. 빈 값은 null */
const Phone = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(\d{8,12})?$/, '숫자 8~12자리로 적어 주세요.'))
  .transform((s) => s || null)
  .nullable();
const Text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((s) => s || null)
    .nullable();
const Career = z.object({ year: z.number().int().min(1950).max(2100), text: z.string().trim().min(1).max(80) });

const ProfileIn = z.object({
  title: Text(40),
  phone: Phone,
  fax: Phone,
  officeAddress: Text(200),
  intro: Text(60),
  specialties: z.array(z.string().trim().min(1).max(20)).max(10),
  careers: z.array(Career).max(20),
});
const CardFields = {
  name: z.string(),
  email: z.string(),
  orgName: z.string(),
  teamName: z.string().nullable(),
  title: z.string().nullable(),
  phone: z.string().nullable(),
  fax: z.string().nullable(),
  officeAddress: z.string().nullable(),
  intro: z.string().nullable(),
  specialties: z.array(z.string()),
  careers: z.array(Career),
  /** data: URL(공개 사진). 없으면 null */
  photo: z.string().nullable(),
};
const CardOut = z.object(CardFields);
const ProfileOut = z.object({
  ...CardFields,
  /** 명함 링크 조각(/card/:slug). null 이면 명함 비공개 */
  cardSlug: z.string().nullable(),
  insurerCodes: z.array(
    z.object({ insurerId: z.number().int(), insurerName: z.string(), lines: z.array(z.string()), code: z.string() }),
  ),
});

type CardRow = {
  name: string;
  email: string;
  org_name: string;
  team_name: string | null;
  title: string | null;
  phone: string | null;
  fax: string | null;
  office_address: string | null;
  intro: string | null;
  specialties: string[];
  careers: { year: number; text: string }[];
  photo: Buffer | Uint8Array | null;
  photo_mime: string | null;
};
const cardOf = (r: CardRow) => ({
  name: r.name,
  email: r.email,
  orgName: r.org_name,
  teamName: r.team_name,
  title: r.title,
  phone: r.phone,
  fax: r.fax,
  officeAddress: r.office_address,
  intro: r.intro,
  specialties: r.specialties ?? [],
  careers: r.careers ?? [],
  photo: r.photo && r.photo_mime ? `data:${r.photo_mime};base64,${Buffer.from(r.photo).toString('base64')}` : null,
});

export function profileRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) =>
    deps.db
      .tenant({ tenantId: req.tenant!.tenantId, userId: req.auth!.sub, role: req.tenant!.role }, fn)
      .catch(mapDbError);
  /** 내 프로필 줄이 없으면 빈 줄을 만든다(칸 하나만 바꾸는 요청도 바로 UPDATE 하게) */
  const ensureRow = (tx: Tx) =>
    tx.execute(sql`insert into app.planner_profile (tenant_id, user_id) values (app.current_tenant(), app.current_user_id())
                   on conflict (tenant_id, user_id) do nothing`);

  async function readProfile(tx: Tx) {
    const r = rowsOf<CardRow & { card_slug: string | null }>(
      await tx.execute(sql`select u.name, u.email::text as email, t.name as org_name, tm.name as team_name,
                                  p.title, p.phone, p.fax, p.office_address, p.intro, coalesce(p.specialties, '{}') as specialties,
                                  coalesce(p.careers, '[]'::jsonb) as careers, p.photo, p.photo_mime, p.card_slug
                             from app.membership m
                             join app.app_user u on u.id = m.user_id
                             join app.tenant t on t.id = m.tenant_id
                             left join app.team tm on tm.id = m.team_id
                             left join app.planner_profile p on p.tenant_id = m.tenant_id and p.user_id = m.user_id
                            where m.tenant_id = app.current_tenant() and m.user_id = app.current_user_id()`),
    )[0]!;
    const insurerCodes = rowsOf<{ insurerId: number; insurerName: string; lines: string[]; code: string }>(
      await tx.execute(sql`select c.insurer_id as "insurerId", i.name as "insurerName",
                                  coalesce((select array_agg(l.line::text order by l.line) from ref.insurer_line l where l.insurer_id = i.id), '{}') as lines,
                                  c.code
                             from app.planner_insurer_code c join ref.insurer i on i.id = c.insurer_id
                            order by i.name`),
    );
    return { ...cardOf(r), cardSlug: r.card_slug, insurerCodes };
  }

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/me/planner-profile',
      {
        preHandler: pre,
        schema: { operationId: 'getPlannerProfile', tags: ['profile'], response: { 200: ProfileOut } },
      },
      async (req) => run(req, readProfile),
    );

    app.put(
      '/me/planner-profile',
      {
        preHandler: pre,
        schema: {
          operationId: 'updatePlannerProfile',
          tags: ['profile'],
          body: ProfileIn,
          response: { 200: ProfileOut },
        },
      },
      async (req) => {
        const b = req.body;
        return run(req, async (tx) => {
          await ensureRow(tx);
          await tx.execute(sql`update app.planner_profile
                                  set title = ${b.title}, phone = ${b.phone}, fax = ${b.fax}, office_address = ${b.officeAddress},
                                      intro = ${b.intro}, specialties = array(select jsonb_array_elements_text(${JSON.stringify(b.specialties)}::jsonb)), careers = ${JSON.stringify(b.careers)}::jsonb,
                                      updated_at = now()
                                where tenant_id = app.current_tenant() and user_id = app.current_user_id()`);
          return readProfile(tx);
        });
      },
    );

    app.put(
      '/me/planner-profile/photo',
      {
        preHandler: pre,
        schema: {
          operationId: 'putPlannerPhoto',
          tags: ['profile'],
          /** 공개 사진(암호화 안 함). 브라우저가 줄인 이미지의 base64 */
          body: z.object({ mime: z.enum(PHOTO_MIMES), data: z.string().max(Math.ceil(PHOTO_MAX_BYTES / 3) * 4) }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        const bytes = Buffer.from(req.body.data, 'base64');
        if (bytes.length === 0 || bytes.length > PHOTO_MAX_BYTES || !MAGIC[req.body.mime](bytes))
          throw new HttpError(400, 'invalid_photo', '사진은 300KB 이하의 JPEG·PNG·WebP 이미지만 올릴 수 있습니다.');
        await run(req, async (tx) => {
          await ensureRow(tx);
          await tx.execute(sql`update app.planner_profile set photo = ${bytes}, photo_mime = ${req.body.mime}, updated_at = now()
                                where tenant_id = app.current_tenant() and user_id = app.current_user_id()`);
        });
        return reply.code(204).send(null);
      },
    );

    app.delete(
      '/me/planner-profile/photo',
      {
        preHandler: pre,
        schema: { operationId: 'deletePlannerPhoto', tags: ['profile'], response: { 204: z.null() } },
      },
      async (req, reply) => {
        await run(req, (tx) =>
          tx.execute(sql`update app.planner_profile set photo = null, photo_mime = null, updated_at = now()
                          where tenant_id = app.current_tenant() and user_id = app.current_user_id()`),
        );
        return reply.code(204).send(null);
      },
    );

    // 명함 공개: 켜면 새 링크(이전 링크는 더 열리지 않음), 끄면 비공개
    app.post(
      '/me/planner-profile/card',
      {
        preHandler: pre,
        schema: {
          operationId: 'setPlannerCard',
          tags: ['profile'],
          body: z.object({ enabled: z.boolean() }),
          response: { 200: z.object({ cardSlug: z.string().nullable() }) },
        },
      },
      async (req) => {
        const slug = req.body.enabled ? randomBytes(16).toString('base64url').slice(0, 22) : null;
        await run(req, async (tx) => {
          await ensureRow(tx);
          await tx.execute(sql`update app.planner_profile set card_slug = ${slug}, updated_at = now()
                                where tenant_id = app.current_tenant() and user_id = app.current_user_id()`);
        });
        return { cardSlug: slug };
      },
    );

    const InsurerParam = z.object({ insurerId: z.coerce.number().int().min(1).max(32767) });
    app.put(
      '/me/insurer-codes/:insurerId',
      {
        preHandler: pre,
        schema: {
          operationId: 'putPlannerInsurerCode',
          tags: ['profile'],
          params: InsurerParam,
          body: z.object({ code: z.string().trim().min(1).max(40) }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        await run(req, (tx) =>
          tx.execute(sql`insert into app.planner_insurer_code (tenant_id, user_id, insurer_id, code)
                         values (app.current_tenant(), app.current_user_id(), ${req.params.insurerId}, ${req.body.code})
                         on conflict (tenant_id, user_id, insurer_id) do update set code = excluded.code`),
        );
        return reply.code(204).send(null);
      },
    );

    app.delete(
      '/me/insurer-codes/:insurerId',
      {
        preHandler: pre,
        schema: {
          operationId: 'deletePlannerInsurerCode',
          tags: ['profile'],
          params: InsurerParam,
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        await run(req, (tx) =>
          tx.execute(sql`delete from app.planner_insurer_code where insurer_id = ${req.params.insurerId}`),
        );
        return reply.code(204).send(null);
      },
    );

    app.get(
      '/public/cards/:slug',
      {
        schema: {
          operationId: 'publicPlannerCard',
          tags: ['public-card'],
          params: z.object({ slug: z.string().regex(/^[A-Za-z0-9_-]{22}$/) }),
          response: { 200: CardOut },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `card:ip:${ipOf(req)}`, rule: { max: 300, windowSec: 15 * 60 } }]);
        reply.header('Cache-Control', 'no-store');
        const r = await deps.db.anon(
          async (tx) => rowsOf<CardRow>(await tx.execute(sql`select * from app.planner_card(${req.params.slug})`))[0],
        );
        if (!r) throw new HttpError(404, 'not_found', '명함을 찾을 수 없습니다. 링크가 바뀌었거나 닫혔을 수 있습니다.');
        return cardOf(r);
      },
    );
  };
}
