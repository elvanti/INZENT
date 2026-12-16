// 영업 관리: 상담 기록(0075)과, 일정·실적 화면이 브라우저에서 계산할 재료. 실적은 고객 증권 중 신규 계약이다(0078).
// 계산(상담 집계·일정 펼치기·월 실적)은 shared 엔진이 브라우저에서 한다. 서버는 RLS 로 보이는 행만 넘긴다.
// 가시성·쓰기는 DB 정책이 강제한다(본인·owner·admin·배정 assistant 열람, 본인·배정 assistant 쓰기). 권한 이름은
// 고객(customer.*)·보험내역(policy.*)을 그대로 쓴다.
import {
  CONSULT_REMIND_MINUTES,
  CONSULT_STAGES,
  isValidLocalDate,
  performanceWindow,
  scheduleAddDays,
  scheduleIsLeapYear,
  summarizeCustomerPolicies,
} from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { pgCause, rowsOf, type Tx } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

function mapDbError(e: unknown): never {
  const c = pgCause(e).code;
  if (c === '42501')
    throw new HttpError(403, 'forbidden', '이 기록을 바꿀 권한이 없습니다(담당 설계사의 고객만 이을 수 있습니다).');
  if (c === '23503' || c === '23514' || c === '22007' || c === '22008')
    throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

const Id = z.object({ id: z.uuid() });
const LocalDate = z.string().refine(isValidLocalDate, '날짜는 YYYY-MM-DD 입니다.');
const LocalDateTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
  .refine(
    (s) => isValidLocalDate(s.slice(0, 10)) && Number(s.slice(11, 13)) < 24 && Number(s.slice(14)) < 60,
    '시각이 올바르지 않습니다.',
  );
const Phone = z.string().regex(/^0\d{8,10}$/, '전화번호는 숫자만 9~11자리입니다.');
const Version = z.number().int().positive();
const YearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, '달은 YYYY-MM 입니다.');

/** 기간에 든 월·일('MM-DD'). 2월 29일 생일은 평년에 2월 28일로 본다(shared scheduleYearlyDate 와 같다) */
function monthDaysIn(from: string, to: string): string[] {
  const out = new Set<string>();
  for (let d = from; d <= to && out.size < 366; d = scheduleAddDays(d, 1)) {
    out.add(d.slice(5));
    if (d.endsWith('-02-28') && !scheduleIsLeapYear(Number(d.slice(0, 4)))) out.add('02-29');
  }
  return [...out];
}

// ───────── 상담 ─────────
const ConsultIn = z.object({
  /** 담당 설계사. 안 보내면 본인. 보조(assistant)는 배정된 설계사를 보낸다 */
  plannerUserId: z.uuid().optional(),
  customerId: z.uuid().nullable().default(null),
  customerName: z.string().trim().min(1).max(50),
  phone: Phone.nullable().default(null),
  stage: z.enum(CONSULT_STAGES),
  at: LocalDateTime,
  memo: z.string().trim().max(4000).default(''),
  placeAddress: z.string().trim().min(1).max(200).nullable().default(null),
  placeDetail: z.string().trim().min(1).max(200).nullable().default(null),
  /** 몇 분 전에 알릴지(0080 웹 푸시). null 이면 알리지 않는다 */
  remindMinutes: z
    .union(CONSULT_REMIND_MINUTES.map((m) => z.literal(m)))
    .nullable()
    .optional(),
});
const ConsultOut = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  plannerUserId: z.uuid(),
  customerId: z.uuid().nullable(),
  customerName: z.string(),
  phone: z.string().nullable(),
  stage: z.enum(CONSULT_STAGES),
  status: z.enum(['scheduled', 'done', 'canceled']),
  at: z.string(),
  memo: z.string(),
  placeAddress: z.string().nullable(),
  placeDetail: z.string().nullable(),
  remindMinutes: z.number().int().nullable(),
  version: z.number().int(),
});
const CONSULT_COLS =
  sql.raw(`id, tenant_id as "tenantId", planner_user_id as "plannerUserId", customer_id as "customerId",
  customer_name as "customerName", phone, stage, status, to_char(at, 'YYYY-MM-DD"T"HH24:MI') as at, memo,
  place_address as "placeAddress", place_detail as "placeDetail", remind_minutes as "remindMinutes", version`);
type ConsultRow = z.infer<typeof ConsultOut>;

// ───────── 실적 계약 = 고객 증권 중 신규 계약(0078) ─────────
const ContractOut = z.object({
  /** 증권 id */
  id: z.uuid(),
  tenantId: z.uuid(),
  /** 고객 담당 설계사 */
  plannerUserId: z.uuid(),
  customerId: z.uuid(),
  status: z.enum(['in_force', 'lapsed', 'terminated']),
  monthlyPremium: z.number().int(),
  contractDate: z.string(),
  insurerName: z.string().nullable(),
  productName: z.string(),
});
type ContractRow = z.infer<typeof ContractOut>;

// ───────── 일정·실적 재료 ─────────
const ScheduleOut = z.object({
  /** 기간에 생일이 들거나 만기 보험이 있는 고객만 */
  customers: z.array(
    z.object({
      id: z.uuid(),
      tenantId: z.uuid(),
      ownerUserId: z.uuid(),
      name: z.string(),
      phone: z.string().nullable(),
      birthDate: z.string().nullable(),
    }),
  ),
  /** 기존·신규 계약 중 유지 중이고 만기가 기간에 드는 것(계약일·만기 표기·피보험자 생년월일로) */
  policies: z.array(
    z.object({ policyId: z.uuid(), customerId: z.uuid(), productName: z.string(), endDate: z.string() }),
  ),
  consultations: z.array(ConsultOut),
});
const PerformanceOut = z.object({
  members: z.array(
    z.object({
      userId: z.uuid(),
      tenantId: z.uuid(),
      name: z.string(),
      role: z.enum(['owner', 'admin', 'team_lead', 'planner', 'assistant']),
      teamId: z.uuid().nullable(),
      active: z.boolean(),
    }),
  ),
  teams: z.array(z.object({ id: z.uuid(), tenantId: z.uuid(), name: z.string(), leaderUserId: z.uuid().nullable() })),
  /** 보조(assistant)일 때 배정된 설계사 */
  assignedPlannerIds: z.array(z.uuid()),
  /** 그달 계산에 쓰이는 신규 계약(고객 이름·연락처 없이) */
  contracts: z.array(ContractOut),
  /** 그달(month) 설계사별 목표(월납보험료, 원). 정하지 않은 사람은 없다 */
  targets: z.array(z.object({ userId: z.uuid(), month: YearMonth, premium: z.number().int() })),
  /**
   * 내 팀 실적(0078 app.team_performance): 그달과 전달의 숫자만. 팀장(lead)이면 설계사별 행, 팀원이면 userId 가 빈 합계 행.
   * 팀이 없거나 설계사(플래너·팀장)가 아니거나 month 를 안 보내면 null
   */
  team: z
    .object({
      id: z.uuid(),
      name: z.string(),
      lead: z.boolean(),
      rows: z.array(
        z.object({
          userId: z.uuid().nullable(),
          month: YearMonth,
          count: z.number().int(),
          premium: z.number().int(),
          lostCount: z.number().int(),
        }),
      ),
    })
    .nullable(),
});

export function salesRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => deps.db.tenant(ctxOf(req), fn).catch(mapDbError);

  /** 수정·지우기가 0행이면 지금 값으로 이유를 가린다(없음·삭제 404, 다른 수정 409, 그 밖 403) */
  async function whyNot(tx: Tx, table: 'consultation', id: string, version?: number): Promise<never> {
    const live = rowsOf<{ version: number; deleted: boolean }>(
      await tx.execute(
        sql`select version, deleted_at is not null as deleted from ${sql.raw(`app.${table}`)} where id = ${id}`,
      ),
    )[0];
    if (!live || live.deleted) throw new HttpError(404, 'not_found', '기록을 찾을 수 없습니다.');
    if (version !== undefined && live.version !== version)
      throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 고쳤습니다. 다시 불러와 주세요.');
    throw new HttpError(403, 'forbidden', '이 기록을 바꿀 권한이 없습니다.');
  }

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    // ───────── 상담 ─────────
    app.get(
      '/consultations',
      {
        preHandler: pre,
        schema: {
          operationId: 'listConsultations',
          tags: ['sales'],
          querystring: z.object({
            from: LocalDate.optional(),
            to: LocalDate.optional(),
            customerId: z.uuid().optional(),
          }),
          response: { 200: z.object({ items: z.array(ConsultOut) }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const { from, to, customerId } = req.query;
        const items = await run(req, async (tx) =>
          rowsOf<ConsultRow>(
            await tx.execute(sql`select ${CONSULT_COLS} from app.consultation where deleted_at is null
                                   ${from ? sql`and at >= ${from}::date` : sql``}
                                   ${to ? sql`and at < ${to}::date + 1` : sql``}
                                   ${customerId ? sql`and customer_id = ${customerId}` : sql``}
                                 order by at desc limit 2000`),
          ),
        );
        return { items };
      },
    );

    app.post(
      '/consultations',
      {
        preHandler: pre,
        schema: { operationId: 'createConsultation', tags: ['sales'], body: ConsultIn, response: { 201: ConsultOut } },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        const b = req.body;
        if (b.placeDetail && !b.placeAddress) throw new HttpError(400, 'invalid', '상세 주소만 따로 넣을 수 없습니다.');
        const me = req.auth!.sub;
        const row = await run(req, async (tx) =>
          rowsOf<ConsultRow>(
            await tx.execute(sql`insert into app.consultation (tenant_id, planner_user_id, customer_id, customer_name, phone, stage, at, memo,
                                   place_address, place_detail, remind_minutes, created_by_user_id)
                                 values (${req.tenant!.tenantId}, ${b.plannerUserId ?? me}, ${b.customerId}, ${b.customerName}, ${b.phone},
                                   ${b.stage}, ${b.at}::timestamp, ${b.memo}, ${b.placeAddress}, ${b.placeDetail}, ${b.remindMinutes ?? null}, ${me})
                                 returning ${CONSULT_COLS}`),
          ),
        );
        return reply.status(201).send(row[0]!);
      },
    );

    app.patch(
      '/consultations/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'updateConsultation',
          tags: ['sales'],
          params: Id,
          body: ConsultIn.omit({ plannerUserId: true }).extend({ version: Version }),
          response: { 200: ConsultOut },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const b = req.body;
        if (b.placeDetail && !b.placeAddress) throw new HttpError(400, 'invalid', '상세 주소만 따로 넣을 수 없습니다.');
        return run(req, async (tx) => {
          const r = rowsOf<ConsultRow>(
            await tx.execute(sql`update app.consultation set customer_id = ${b.customerId}, customer_name = ${b.customerName},
                                   phone = ${b.phone}, stage = ${b.stage}, at = ${b.at}::timestamp, memo = ${b.memo},
                                   place_address = ${b.placeAddress}, place_detail = ${b.placeDetail},
                                   remind_minutes = ${b.remindMinutes === undefined ? sql`remind_minutes` : b.remindMinutes}
                                 where id = ${req.params.id} and version = ${b.version} and deleted_at is null
                                 returning ${CONSULT_COLS}`),
          )[0];
          return r ?? whyNot(tx, 'consultation', req.params.id, b.version);
        });
      },
    );

    // 완료 표시·취소·예정으로 되돌리기
    app.put(
      '/consultations/:id/status',
      {
        preHandler: pre,
        schema: {
          operationId: 'setConsultationStatus',
          tags: ['sales'],
          params: Id,
          body: z.object({ status: z.enum(['scheduled', 'done', 'canceled']), version: Version }),
          response: { 200: ConsultOut },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        return run(req, async (tx) => {
          const r = rowsOf<ConsultRow>(
            await tx.execute(sql`update app.consultation set status = ${req.body.status}
                                 where id = ${req.params.id} and version = ${req.body.version} and deleted_at is null
                                 returning ${CONSULT_COLS}`),
          )[0];
          return r ?? whyNot(tx, 'consultation', req.params.id, req.body.version);
        });
      },
    );

    app.delete(
      '/consultations/:id',
      {
        preHandler: pre,
        schema: { operationId: 'deleteConsultation', tags: ['sales'], params: Id, response: { 204: z.null() } },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        await run(req, async (tx) => {
          const n = rowsOf(
            await tx.execute(
              sql`update app.consultation set deleted_at = now() where id = ${req.params.id} and deleted_at is null returning id`,
            ),
          ).length;
          if (n === 0) await whyNot(tx, 'consultation', req.params.id);
        });
        return reply.status(204).send(null);
      },
    );

    // ───────── 일정 재료: 보이는 고객(생일)·기존 보험(만기)·상담 ─────────
    app.get(
      '/schedule/sources',
      {
        preHandler: pre,
        schema: {
          operationId: 'getScheduleSources',
          tags: ['sales'],
          querystring: z.object({ from: LocalDate, to: LocalDate }),
          response: { 200: ScheduleOut },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const { from, to } = req.query;
        if (to < from) throw new HttpError(400, 'invalid', '기간이 올바르지 않습니다.');
        return run(req, async (tx) => {
          const policyRows = rowsOf<{
            id: string;
            customerId: string;
            productName: string;
            premiumKrw: number | null;
            contractDate: string | null;
            endTermCode: string | null;
            paymentTermCode: string | null;
            insuredBirthDate: string | null;
          }>(
            await tx.execute(sql`select p.id, p.customer_id as "customerId", p.product_name as "productName", p.premium_krw::int as "premiumKrw",
                                        p.contract_date::text as "contractDate", p.end_term_code as "endTermCode",
                                        p.payment_term_code as "paymentTermCode",
                                        ic.birth_date::text as "insuredBirthDate"
                                   from app.policy p join app.customer c on c.id = p.customer_id and c.deleted_at is null
                                   -- 하위 쿼리로 찾으면 RLS 때문에 인덱스를 못 타고 증권마다 고객 표를 다 읽는다
                                   left join app.customer ic on ic.id = coalesce(p.insured_customer_id, p.customer_id)
                                  -- 제안만 한 보험과 해지·실효된 보험은 만기를 챙기지 않는다
                                  where p.deleted_at is null and p.contract_status <> 'planned' and p.keep_status = 'in_force'`),
          );
          const summary = summarizeCustomerPolicies(
            policyRows.map((r) => ({ ...r, deletedAt: null })),
            new Date(now()).toISOString(),
          );
          const byId = new Map(policyRows.map((r) => [r.id, r]));
          const policies = summary.items.flatMap((i) =>
            i.maturityDate && i.maturityDate >= from && i.maturityDate <= to
              ? [
                  {
                    policyId: i.id,
                    customerId: byId.get(i.id)!.customerId,
                    productName: i.productName,
                    endDate: i.maturityDate,
                  },
                ]
              : [],
          );
          const consultations = rowsOf<ConsultRow>(
            await tx.execute(sql`select ${CONSULT_COLS} from app.consultation
                                  where deleted_at is null and at >= ${from}::date and at < ${to}::date + 1 order by at`),
          );
          // 이 기간에 일정이 생기는 고객만: 생일이 들거나 위 만기 보험을 가진 고객
          const maturing = [...new Set(policies.map((p) => p.customerId))].join(',');
          const customers = rowsOf<z.infer<typeof ScheduleOut>['customers'][number]>(
            await tx.execute(sql`select id, tenant_id as "tenantId", owner_user_id as "ownerUserId", name, phone,
                                        birth_date::text as "birthDate"
                                   from app.customer
                                  where deleted_at is null
                                    and (to_char(birth_date, 'MM-DD') = any(string_to_array(${monthDaysIn(from, to).join(',')}, ','))
                                         or id = any(string_to_array(${maturing}, ',')::uuid[]))
                                  order by name limit 10000`),
          );
          return { customers, policies, consultations };
        });
      },
    );

    // ───────── 실적 재료: 구성원·팀·보이는 계약(고객 정보 없이) ─────────
    app.get(
      '/performance',
      {
        preHandler: pre,
        schema: {
          operationId: 'getPerformanceSources',
          tags: ['sales'],
          /** 그달 계산에 쓰이는 계약과 목표만. 안 보내면(이전 클라이언트) 계약 전부, 목표 없음 */
          querystring: z.object({ month: YearMonth.optional() }),
          response: { 200: PerformanceOut },
        },
      },
      async (req) => {
        permit(req, 'policy.read', now());
        const { month } = req.query;
        const window = month ? performanceWindow(month) : null;
        return run(req, async (tx) => {
          const members = rowsOf<z.infer<typeof PerformanceOut>['members'][number]>(
            await tx.execute(sql`select m.user_id as "userId", m.tenant_id as "tenantId", u.name, m.role::text as role,
                                        m.team_id as "teamId", m.status = 'active' as active
                                   from app.membership m join app.app_user u on u.id = m.user_id
                                  where m.tenant_id = app.current_tenant() and m.status in ('active', 'suspended', 'left')
                                  order by u.name`),
          );
          const teams = rowsOf<z.infer<typeof PerformanceOut>['teams'][number]>(
            await tx.execute(
              sql`select id, tenant_id as "tenantId", name, leader_user_id as "leaderUserId" from app.team order by name`,
            ),
          );
          const assignedPlannerIds =
            req.tenant!.role === 'assistant'
              ? rowsOf<{ p: string }>(
                  await tx.execute(sql`select planner_user_id as p from app.assistant_assignment
                                        where assistant_user_id = ${req.auth!.sub} and revoked_at is null`),
                ).map((r) => r.p)
              : [];
          const contracts = rowsOf<ContractRow>(
            await tx.execute(sql`select p.id, p.tenant_id as "tenantId", c.owner_user_id as "plannerUserId", p.customer_id as "customerId",
                                        p.keep_status as status, p.premium_krw::int as "monthlyPremium", p.contract_date::text as "contractDate",
                                        coalesce(p.insurer_name, i.name) as "insurerName", p.product_name as "productName"
                                   from app.policy p join app.customer c on c.id = p.customer_id and c.deleted_at is null
                                   left join ref.insurer i on i.id = p.insurer_id
                                  where p.deleted_at is null and p.contract_status = 'new'
                                   ${window ? sql`and p.contract_date >= ${window.from}::date and p.contract_date < ${window.before}::date` : sql``}
                                  order by p.contract_date, p.id`),
          );
          const targets = month
            ? rowsOf<z.infer<typeof PerformanceOut>['targets'][number]>(
                await tx.execute(sql`select planner_user_id as "userId", to_char(month, 'YYYY-MM') as month, premium::int as premium
                                       from app.performance_target where month = ${`${month}-01`}::date and premium is not null`),
              )
            : [];
          const sub = req.auth!.sub;
          const myTeam = teams.find((t) => t.id === members.find((m) => m.userId === sub && m.active)?.teamId);
          const team =
            month && myTeam && (req.tenant!.role === 'planner' || req.tenant!.role === 'team_lead')
              ? {
                  id: myTeam.id,
                  name: myTeam.name,
                  lead: myTeam.leaderUserId === sub,
                  rows: rowsOf<NonNullable<z.infer<typeof PerformanceOut>['team']>['rows'][number]>(
                    await tx.execute(sql`select planner_user_id as "userId", month, contract_count as count,
                                                premium_krw::float8 as premium, lost_count as "lostCount"
                                           from app.team_performance((${`${month}-01`}::date - interval '1 month')::date,
                                                                     (${`${month}-01`}::date + interval '1 month')::date)`),
                  ),
                }
              : null;
          return { members, teams, assignedPlannerIds, contracts, targets, team };
        });
      },
    );

    // 내 월 목표 정하기(null 이면 지우기). 본인 것만 쓴다(DB 정책)
    app.put(
      '/performance/targets/:month',
      {
        preHandler: pre,
        schema: {
          operationId: 'setPerformanceTarget',
          tags: ['sales'],
          params: z.object({ month: YearMonth }),
          body: z.object({ premium: z.number().int().min(1).max(1_000_000_000).nullable() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'policy.write', now());
        const { premium } = req.body;
        await run(req, (tx) =>
          tx.execute(sql`insert into app.performance_target (tenant_id, planner_user_id, month, premium)
                         values (${req.tenant!.tenantId}, ${req.auth!.sub}, ${`${req.params.month}-01`}::date, ${premium})
                         on conflict (tenant_id, planner_user_id, month) do update set premium = excluded.premium, updated_at = now()`),
        );
        return reply.status(204).send(null);
      },
    );
  };
}
