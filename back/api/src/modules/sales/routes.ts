// 영업 관리: 상담 기록·실적 계약(0075)과, 일정·실적 화면이 브라우저에서 계산할 재료.
// 계산(상담 집계·일정 펼치기·실적·유지율)은 shared 엔진이 브라우저에서 한다. 서버는 RLS 로 보이는 행만 넘긴다.
// 가시성·쓰기는 DB 정책이 강제한다(본인·owner·admin·배정 assistant 열람, 본인·배정 assistant 쓰기). 권한 이름은
// 고객(customer.*)·보험내역(policy.*)을 그대로 쓴다.
import {
  CONSULT_STAGES,
  CONTRACT_STATUSES,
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
  version: z.number().int(),
});
const CONSULT_COLS =
  sql.raw(`id, tenant_id as "tenantId", planner_user_id as "plannerUserId", customer_id as "customerId",
  customer_name as "customerName", phone, stage, status, to_char(at, 'YYYY-MM-DD"T"HH24:MI') as at, memo,
  place_address as "placeAddress", place_detail as "placeDetail", version`);
type ConsultRow = z.infer<typeof ConsultOut>;

// ───────── 실적 계약 ─────────
const ContractIn = z.object({
  plannerUserId: z.uuid().optional(),
  customerId: z.uuid().nullable().default(null),
  status: z.enum(CONTRACT_STATUSES),
  monthlyPremium: z.number().int().min(0).max(100_000_000),
  expectedDate: LocalDate.nullable().default(null),
  contractDate: LocalDate.nullable().default(null),
  firstPaidDate: LocalDate.nullable().default(null),
  paidInstallments: z.number().int().min(0).max(1200).default(0),
  insurerName: z.string().trim().min(1).max(100).nullable().default(null),
  productName: z.string().trim().min(1).max(200).nullable().default(null),
});
const ContractOut = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  plannerUserId: z.uuid(),
  customerId: z.uuid().nullable(),
  /** 이은 고객 이름(보이는 고객만). 실적 화면(owner·admin)은 쓰지 않는다 */
  customerName: z.string().nullable(),
  status: z.enum(CONTRACT_STATUSES),
  monthlyPremium: z.number().int(),
  expectedDate: z.string().nullable(),
  contractDate: z.string().nullable(),
  firstPaidDate: z.string().nullable(),
  paidInstallments: z.number().int(),
  insurerName: z.string().nullable(),
  productName: z.string().nullable(),
  version: z.number().int(),
});
const CONTRACT_COLS =
  sql.raw(`k.id, k.tenant_id as "tenantId", k.planner_user_id as "plannerUserId", k.customer_id as "customerId",
  (select c.name from app.customer c where c.id = k.customer_id) as "customerName", k.status, k.monthly_premium::int as "monthlyPremium",
  k.expected_date::text as "expectedDate", k.contract_date::text as "contractDate", k.first_paid_date::text as "firstPaidDate",
  k.paid_installments as "paidInstallments", k.insurer_name as "insurerName", k.product_name as "productName", k.version`);
/** 실적이 놓이는 날: 예정·무산은 예정일, 성립은 계약일(shared performance 와 같다) */
const CONTRACT_DAY = sql.raw(
  `(case when k.status in ('planned', 'dropped') then k.expected_date else k.contract_date end)`,
);
type ContractRow = z.infer<typeof ContractOut>;

function checkContract(b: z.infer<typeof ContractIn>) {
  const completed = b.status === 'in_force' || b.status === 'lapsed' || b.status === 'terminated';
  if (completed && !b.contractDate) throw new HttpError(400, 'invalid', '성립한 계약은 계약일을 넣어 주세요.');
  if (!completed && !b.expectedDate) throw new HttpError(400, 'invalid', '예정·무산 계약은 예정일을 넣어 주세요.');
  if (b.firstPaidDate && !b.contractDate) throw new HttpError(400, 'invalid', '첫 납입일은 계약일과 함께 넣어 주세요.');
}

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
  /** 기존 보험 중 만기가 기간에 드는 것(계약일·만기 표기·피보험자 생년월일로) */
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
  contracts: z.array(ContractOut.omit({ customerName: true, customerId: true })),
  /** 그달(month) 설계사별 목표(월납보험료, 원). 정하지 않은 사람은 없다 */
  targets: z.array(z.object({ userId: z.uuid(), month: YearMonth, premium: z.number().int() })),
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
  async function whyNot(
    tx: Tx,
    table: 'consultation' | 'sales_contract',
    id: string,
    version?: number,
  ): Promise<never> {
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
                                   place_address, place_detail, created_by_user_id)
                                 values (${req.tenant!.tenantId}, ${b.plannerUserId ?? me}, ${b.customerId}, ${b.customerName}, ${b.phone},
                                   ${b.stage}, ${b.at}::timestamp, ${b.memo}, ${b.placeAddress}, ${b.placeDetail}, ${me})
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
                                   place_address = ${b.placeAddress}, place_detail = ${b.placeDetail}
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

    // ───────── 실적 계약 ─────────
    app.get(
      '/sales-contracts',
      {
        preHandler: pre,
        schema: {
          operationId: 'listSalesContracts',
          tags: ['sales'],
          /** 한 설계사의 계약만(대표·관리자는 조직 전체가 보인다) */
          querystring: z.object({ plannerUserId: z.uuid().optional() }),
          response: { 200: z.object({ items: z.array(ContractOut) }) },
        },
      },
      async (req) => {
        permit(req, 'policy.read', now());
        const { plannerUserId } = req.query;
        const items = await run(req, async (tx) =>
          rowsOf<ContractRow>(
            await tx.execute(sql`select ${CONTRACT_COLS} from app.sales_contract k where k.deleted_at is null
                                   ${plannerUserId ? sql`and k.planner_user_id = ${plannerUserId}` : sql``}
                                 order by coalesce(k.contract_date, k.expected_date) desc, k.created_at desc limit 5000`),
          ),
        );
        return { items };
      },
    );

    app.post(
      '/sales-contracts',
      {
        preHandler: pre,
        schema: {
          operationId: 'createSalesContract',
          tags: ['sales'],
          body: ContractIn,
          response: { 201: ContractOut },
        },
      },
      async (req, reply) => {
        permit(req, 'policy.write', now());
        const b = req.body;
        checkContract(b);
        const me = req.auth!.sub;
        const row = await run(req, async (tx) =>
          rowsOf<ContractRow>(
            await tx.execute(sql`with ins as (
                insert into app.sales_contract (tenant_id, planner_user_id, customer_id, status, monthly_premium, expected_date, contract_date,
                  first_paid_date, paid_installments, insurer_name, product_name, created_by_user_id)
                values (${req.tenant!.tenantId}, ${b.plannerUserId ?? me}, ${b.customerId}, ${b.status}, ${b.monthlyPremium},
                  ${b.expectedDate}::date, ${b.contractDate}::date, ${b.firstPaidDate}::date, ${b.paidInstallments}, ${b.insurerName},
                  ${b.productName}, ${me})
                returning *) select ${CONTRACT_COLS} from ins k`),
          ),
        );
        return reply.status(201).send(row[0]!);
      },
    );

    app.patch(
      '/sales-contracts/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'updateSalesContract',
          tags: ['sales'],
          params: Id,
          body: ContractIn.omit({ plannerUserId: true }).extend({ version: Version }),
          response: { 200: ContractOut },
        },
      },
      async (req) => {
        permit(req, 'policy.write', now());
        const b = req.body;
        checkContract(b);
        return run(req, async (tx) => {
          const r = rowsOf<ContractRow>(
            await tx.execute(sql`with up as (
                update app.sales_contract set customer_id = ${b.customerId}, status = ${b.status}, monthly_premium = ${b.monthlyPremium},
                  expected_date = ${b.expectedDate}::date, contract_date = ${b.contractDate}::date, first_paid_date = ${b.firstPaidDate}::date,
                  paid_installments = ${b.paidInstallments}, insurer_name = ${b.insurerName}, product_name = ${b.productName}
                where id = ${req.params.id} and version = ${b.version} and deleted_at is null returning *)
              select ${CONTRACT_COLS} from up k`),
          )[0];
          return r ?? whyNot(tx, 'sales_contract', req.params.id, b.version);
        });
      },
    );

    app.delete(
      '/sales-contracts/:id',
      {
        preHandler: pre,
        schema: { operationId: 'deleteSalesContract', tags: ['sales'], params: Id, response: { 204: z.null() } },
      },
      async (req, reply) => {
        permit(req, 'policy.write', now());
        await run(req, async (tx) => {
          const n = rowsOf(
            await tx.execute(
              sql`update app.sales_contract set deleted_at = now() where id = ${req.params.id} and deleted_at is null returning id`,
            ),
          ).length;
          if (n === 0) await whyNot(tx, 'sales_contract', req.params.id);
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
                                  where p.deleted_at is null and p.contract_status = 'existing'`),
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
            await tx.execute(sql`select ${CONTRACT_COLS} from app.sales_contract k where k.deleted_at is null
                                   ${window ? sql`and ${CONTRACT_DAY} >= ${window.from}::date and ${CONTRACT_DAY} < ${window.before}::date` : sql``}`),
          ).map(({ customerName: _n, customerId: _c, ...rest }) => {
            void _n;
            void _c;
            return rest;
          });
          const targets = month
            ? rowsOf<z.infer<typeof PerformanceOut>['targets'][number]>(
                await tx.execute(sql`select planner_user_id as "userId", to_char(month, 'YYYY-MM') as month, premium::int as premium
                                       from app.performance_target where month = ${`${month}-01`}::date and premium is not null`),
              )
            : [];
          return { members, teams, assignedPlannerIds, contracts, targets };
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
