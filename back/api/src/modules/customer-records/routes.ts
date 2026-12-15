// 고객 하위 기록: 가족·관계(F03, TASK-043)와 보험내역(F05, TASK-047 — 증권 파일 업로드 제외).
// 관계는 양방향 행(shared withInverse), 보험내역 입력은 shared validatePolicyInput, 요약은 summarizeCustomerPolicies.
// 범위는 DB 정책이 강제한다(0005·0006: 부모 고객의 가시성·쓰기, 남의 고객·파일 연결 금지).
import {
  checkNewRelation,
  RELATION_CODES,
  RELATION_ERROR_MESSAGES,
  summarizeCustomerPolicies,
  validatePolicyInput,
  withInverse,
  type Customer,
  type Gender,
  type PolicyInput,
  type RelationCode,
} from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { audit } from '../../audit.js';
import { rowsOf, type Tx, pgCause } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

function mapDbError(e: unknown): never {
  const c = pgCause(e).code;
  if (c === '42501') throw new HttpError(403, 'forbidden', '이 고객의 기록을 바꿀 권한이 없습니다.');
  if (c === '23505') throw new HttpError(409, 'duplicate', '이미 등록되어 있습니다.');
  if (c === '23503' || c === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

type CustomerLite = {
  id: string;
  tenantId: string;
  gender: Gender | null;
  birthDate: string | null;
  deletedAt: string | null;
  name: string;
};
async function visibleCustomer(tx: Tx, id: string): Promise<CustomerLite | undefined> {
  return rowsOf<CustomerLite>(
    await tx.execute(sql`select id, tenant_id as "tenantId", gender, birth_date::text as "birthDate", deleted_at::text as "deletedAt", name
                           from app.customer where id = ${id}`),
  )[0];
}
const notFound = () => new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');

const RelationOut = z.object({
  relatedCustomerId: z.uuid(),
  relatedName: z.string(),
  relationCode: z.enum(RELATION_CODES),
});
/** 0059: 특약 한 줄(증권 붙여 넣기로 만든 카드). category = 표준 보장 이름(못 맞추면 null) */
const POLICY_CONTRACT_STATUSES = ['existing', 'planned', 'new'] as const;
const POLICY_KEEP_STATUSES = ['in_force', 'lapsed', 'terminated'] as const;
const PolicyRider = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(100).nullable(),
  amountKrw: z.number().int().min(0).max(1_000_000_000_000).nullable(),
});
const PolicyFields = z.object({
  insurerId: z.number().int().positive().nullable().default(null),
  line: z.string().nullable().default(null),
  productName: z.string(),
  policyNumber: z.string().nullable().default(null),
  contractorCustomerId: z.uuid().nullable().default(null),
  contractorName: z.string().nullable().default(null),
  insuredCustomerId: z.uuid().nullable().default(null),
  insuredName: z.string().nullable().default(null),
  premium: z.union([z.string(), z.number()]).nullable().default(null),
  contractDate: z.string().nullable().default(null),
  endTermCode: z.string().nullable().default(null),
  endTermText: z.string().nullable().default(null),
  paymentTermCode: z.string().nullable().default(null),
  paymentTermText: z.string().nullable().default(null),
  /** 0032·0078: existing 기존 보험 · planned 신규 제안 · new 신규 계약(실적. 계약일·월 보험료 필수) */
  contractStatus: z.enum(POLICY_CONTRACT_STATUSES).default('existing'),
  /** 0078: 유지·실효·해지. 안 보내면 새 증권은 유지, 수정은 지금 값 */
  keepStatus: z.enum(POLICY_KEEP_STATUSES).optional(),
  /** 0059: 증권 글에서 읽은 보험사 이름·특약. 수정 때 안 보내면 지금 값을 둔다 */
  insurerName: z.string().trim().min(1).max(100).nullable().optional(),
  riders: z.array(PolicyRider).max(300).nullable().optional(),
});
const PolicyOut = z.object({
  id: z.uuid(),
  customerId: z.uuid(),
  insurerId: z.number().int().nullable(),
  line: z.string().nullable(),
  productName: z.string(),
  policyNumber: z.string().nullable(),
  contractorCustomerId: z.uuid().nullable(),
  contractorName: z.string().nullable(),
  insuredCustomerId: z.uuid().nullable(),
  insuredName: z.string().nullable(),
  /** D-033: 월 보험료로 가정 */
  premiumKrw: z.number().int().nullable(),
  contractDate: z.string().nullable(),
  endTermCode: z.string().nullable(),
  endTermText: z.string().nullable(),
  paymentTermCode: z.string().nullable(),
  paymentTermText: z.string().nullable(),
  /** 증권 파일(암호문, FN-061). 없거나 삭제(키 파기 포함)됐으면 null. 본문은 GET /files/:id/content, 키는 /files/:id/key */
  certificate: z.object({ fileId: z.uuid(), mime: z.string() }).nullable(),
  contractStatus: z.enum(POLICY_CONTRACT_STATUSES),
  keepStatus: z.enum(POLICY_KEEP_STATUSES),
  insurerName: z.string().nullable(),
  riders: z.array(PolicyRider).nullable(),
  version: z.number().int(),
});
type PolicyRowOut = z.infer<typeof PolicyOut> & { deletedAt: string | null; insuredBirthDate: string | null };
const POLICY_COLS =
  sql.raw(`p.id, p.customer_id as "customerId", p.insurer_id as "insurerId", p.line::text as line, p.product_name as "productName",
  p.policy_number as "policyNumber", p.contractor_customer_id as "contractorCustomerId", p.contractor_name as "contractorName",
  p.insured_customer_id as "insuredCustomerId", p.insured_name as "insuredName", p.premium_krw::int as "premiumKrw",
  p.contract_date::text as "contractDate", p.end_term_code as "endTermCode", p.end_term_text as "endTermText",
  p.payment_term_code as "paymentTermCode", p.payment_term_text as "paymentTermText", p.contract_status as "contractStatus",
  p.keep_status as "keepStatus", p.insurer_name as "insurerName", p.riders, p.version, p.deleted_at::text as "deletedAt",
  (select json_build_object('fileId', f.id, 'mime', f.mime) from app.file_object f
    where f.id = p.certificate_file_id and f.deleted_at is null) as certificate,
  -- coalesce 로 한 번에 찾으면 RLS 때문에 인덱스를 못 타고 증권마다 고객 표를 다 읽는다
  case when p.insured_customer_id is null then (select birth_date::text from app.customer ic where ic.id = p.customer_id)
       else (select birth_date::text from app.customer ic where ic.id = p.insured_customer_id) end as "insuredBirthDate"`);
const ridersJson = (r: z.infer<typeof PolicyRider>[] | null | undefined) => (r ? JSON.stringify(r) : null);
const policyOut = (r: PolicyRowOut) => {
  const { deletedAt: _x, insuredBirthDate: _y, ...rest } = r;
  void _x;
  void _y;
  return rest;
};

export function customerRecordRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => deps.db.tenant(ctxOf(req), fn).catch(mapDbError);

  /** shared 검증에 넣을 문맥(보험사·관련 고객·같은 고객의 기존 증권) */
  async function validatePolicy(tx: Tx, req: FastifyRequest, input: PolicyInput, editingId?: string) {
    const ids = [input.customerId, input.contractorCustomerId, input.insuredCustomerId].filter((x): x is string => !!x);
    const customers = rowsOf<{ id: string; tenantId: string; deletedAt: string | null; birthDate: string | null }>(
      await tx.execute(sql`select id, tenant_id as "tenantId", deleted_at::text as "deletedAt", birth_date::text as "birthDate"
                             from app.customer where id in (${sql.join(
                               ids.map((i) => sql`${i}`),
                               sql`, `,
                             )})`),
    );
    const insurers = rowsOf<{ id: number; active: boolean }>(await tx.execute(sql`select id, active from ref.insurer`));
    const existing = rowsOf<{
      id: string;
      customerId: string;
      insurerId: number | null;
      policyNumber: string | null;
      deletedAt: string | null;
    }>(
      await tx.execute(sql`select id, customer_id as "customerId", insurer_id as "insurerId", policy_number as "policyNumber",
                                  deleted_at::text as "deletedAt" from app.policy where customer_id = ${input.customerId}`),
    );
    const v = validatePolicyInput(input, {
      tenantId: req.tenant!.tenantId,
      now: new Date(now()).toISOString(),
      insurers,
      customers,
      existing,
      ...(editingId && { editingId }),
    });
    if (!v.ok) throw new HttpError(400, 'invalid_policy', v.issues.map((i) => `${i.field}: ${i.message}`).join(' / '));
    return v.value;
  }
  /** 신규 계약은 실적(계약일의 달·월 보험료)이 되므로 둘 다 있어야 한다(DB 검사 0078 과 같다) */
  function checkNewContract(status: string, v: { contractDate: string | null; premiumKrw: number | null }) {
    if (status === 'new' && (!v.contractDate || v.premiumKrw === null))
      throw new HttpError(400, 'invalid_policy', '신규 계약은 계약일과 월 보험료를 넣어 주세요.');
  }

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    const Id = z.object({ id: z.uuid() });

    // ───────── 가족·관계 ─────────
    app.get(
      '/customers/:id/relations',
      {
        preHandler: pre,
        schema: {
          operationId: 'listRelations',
          tags: ['customers'],
          params: Id,
          response: { 200: z.object({ items: z.array(RelationOut) }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const items = await run(req, async (tx) => {
          if (!(await visibleCustomer(tx, req.params.id))) throw notFound();
          return rowsOf<z.infer<typeof RelationOut>>(
            await tx.execute(sql`select r.related_customer_id as "relatedCustomerId", c.name as "relatedName", r.relation_code as "relationCode"
                                   from app.customer_relation r join app.customer c on c.id = r.related_customer_id
                                  where r.customer_id = ${req.params.id} and c.deleted_at is null order by c.name`),
          );
        });
        return { items };
      },
    );

    // 관계 하나 = 양방향 행 2개(related가 '부'이면 반대쪽은 '자녀'). 두 고객 모두 쓸 수 있어야 한다(DB 정책).
    app.post(
      '/customers/:id/relations',
      {
        preHandler: pre,
        schema: {
          operationId: 'addRelation',
          tags: ['customers'],
          params: Id,
          body: z.object({ relatedCustomerId: z.uuid(), relationCode: z.enum(RELATION_CODES) }),
          response: { 201: RelationOut },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        const out = await run(req, async (tx) => {
          const a = await visibleCustomer(tx, req.params.id);
          const b = await visibleCustomer(tx, req.body.relatedCustomerId);
          if (!a) throw notFound();
          const rel = {
            customerId: a.id,
            relatedCustomerId: req.body.relatedCustomerId,
            relationCode: req.body.relationCode as RelationCode,
          };
          const existing = rowsOf<{ customerId: string; relatedCustomerId: string; relationCode: RelationCode }>(
            await tx.execute(sql`select customer_id as "customerId", related_customer_id as "relatedCustomerId", relation_code as "relationCode"
                                   from app.customer_relation where customer_id = ${a.id}`),
          );
          const map = new Map<string, Pick<Customer, 'tenantId' | 'deletedAt'>>([
            [a.id, a],
            ...(b ? [[b.id, b] as const] : []),
          ]);
          const err = checkNewRelation(rel, existing, map);
          if (err)
            throw new HttpError(
              err === 'missing_customer' ? 404 : 400,
              `relation_${err}`,
              RELATION_ERROR_MESSAGES[err],
            );
          for (const r of withInverse(rel, a.gender))
            await tx.execute(sql`insert into app.customer_relation (tenant_id, customer_id, related_customer_id, relation_code)
                                 values (${req.tenant!.tenantId}, ${r.customerId}, ${r.relatedCustomerId}, ${r.relationCode})`);
          return { relatedCustomerId: b!.id, relatedName: b!.name, relationCode: rel.relationCode };
        });
        return reply.status(201).send(out);
      },
    );

    app.delete(
      '/customers/:id/relations/:relatedId',
      {
        preHandler: pre,
        schema: {
          operationId: 'removeRelation',
          tags: ['customers'],
          params: z.object({ id: z.uuid(), relatedId: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        const pair = sql`(customer_id = ${req.params.id} and related_customer_id = ${req.params.relatedId})
                          or (customer_id = ${req.params.relatedId} and related_customer_id = ${req.params.id})`;
        await run(req, async (tx) => {
          const seen = rowsOf(await tx.execute(sql`select 1 from app.customer_relation where ${pair}`)).length;
          const n = rowsOf(await tx.execute(sql`delete from app.customer_relation where ${pair} returning id`)).length;
          if (n === 0 && seen === 0) throw new HttpError(404, 'not_found', '관계를 찾을 수 없습니다.');
          // 삭제 정책은 앞쪽 고객의 쓰기 권한만 본다: 상대 고객을 쓸 수 없으면 반대 방향 행이 조용히 남는다 — 한쪽만 지우지 않고 거부(되돌림)
          if (n < seen)
            throw new HttpError(403, 'forbidden', '두 고객을 모두 수정할 수 있어야 관계를 지울 수 있습니다.');
        });
        return reply.status(204).send(null);
      },
    );

    // ───────── 보험내역 ─────────
    app.get(
      '/customers/:id/policies',
      {
        preHandler: pre,
        schema: {
          operationId: 'listPolicies',
          tags: ['policies'],
          params: Id,
          response: {
            200: z.object({
              items: z.array(
                PolicyOut.extend({
                  status: z.string(),
                  maturityDate: z.string().nullable(),
                  maturingSoon: z.boolean(),
                }),
              ),
              monthlyPremiumKrw: z.number().int(),
              unknownCount: z.number().int(),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'policy.read', now());
        const rows = await run(req, async (tx) => {
          if (!(await visibleCustomer(tx, req.params.id))) throw notFound();
          return rowsOf<PolicyRowOut>(
            await tx.execute(sql`select ${POLICY_COLS} from app.policy p where p.customer_id = ${req.params.id} and p.deleted_at is null
                                  order by p.contract_date desc nulls last, p.created_at desc`),
          );
        });
        const s = summarizeCustomerPolicies(rows, new Date(now()).toISOString());
        const byId = new Map(s.items.map((i) => [i.id, i]));
        return {
          items: rows.map((r) => ({
            ...policyOut(r),
            status: byId.get(r.id)!.status,
            maturityDate: byId.get(r.id)!.maturityDate,
            maturingSoon: byId.get(r.id)!.maturingSoon,
          })),
          monthlyPremiumKrw: s.monthlyPremiumKrw,
          unknownCount: s.unknownCount,
        };
      },
    );

    app.post(
      '/customers/:id/policies',
      {
        preHandler: pre,
        schema: {
          operationId: 'createPolicy',
          tags: ['policies'],
          params: Id,
          body: PolicyFields,
          response: { 201: PolicyOut },
        },
      },
      async (req, reply) => {
        permit(req, 'policy.write', now());
        const row = await run(req, async (tx) => {
          if (!(await visibleCustomer(tx, req.params.id))) throw notFound();
          const v = await validatePolicy(tx, req, { ...req.body, customerId: req.params.id });
          checkNewContract(req.body.contractStatus, v);
          return rowsOf<PolicyRowOut>(
            await tx.execute(sql`with ins as (
                insert into app.policy (tenant_id, customer_id, insurer_id, line, product_name, policy_number, contractor_customer_id, contractor_name,
                  insured_customer_id, insured_name, premium_krw, contract_date, end_term_code, end_term_text, payment_term_code, payment_term_text, contract_status, keep_status, insurer_name, riders)
                values (${req.tenant!.tenantId}, ${req.params.id}, ${v.insurerId}, ${v.line}::app.insurance_line, ${v.productName.trim()}, ${v.policyNumber},
                  ${v.contractorCustomerId}, ${v.contractorName}, ${v.insuredCustomerId}, ${v.insuredName}, ${v.premiumKrw}, ${v.contractDate}::date,
                  ${v.endTermCode}, ${v.endTermText}, ${v.paymentTermCode}, ${v.paymentTermText}, ${req.body.contractStatus}, ${req.body.keepStatus ?? 'in_force'},
                  ${req.body.insurerName ?? null}, ${ridersJson(req.body.riders)}::jsonb)
                returning *) select ${POLICY_COLS} from ins p`),
          )[0]!;
        });
        return reply.status(201).send(policyOut(row));
      },
    );

    app.patch(
      '/policies/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'updatePolicy',
          tags: ['policies'],
          params: Id,
          // 계약 구분을 안 보내면 지금 값을 둔다(수정 화면이 이 칸을 모를 때 예정 보험이 기존으로 바뀌지 않게)
          body: PolicyFields.extend({
            version: z.number().int().positive(),
            contractStatus: z.enum(POLICY_CONTRACT_STATUSES).optional(),
          }),
          response: { 200: PolicyOut },
        },
      },
      async (req) => {
        permit(req, 'policy.write', now());
        const row = await run(req, async (tx) => {
          const cur = rowsOf<{ customerId: string; version: number; contractStatus: string }>(
            await tx.execute(
              sql`select customer_id as "customerId", version, contract_status as "contractStatus"
                    from app.policy where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          if (!cur) throw new HttpError(404, 'not_found', '보험내역을 찾을 수 없습니다.');
          const v = await validatePolicy(tx, req, { ...req.body, customerId: cur.customerId }, req.params.id);
          checkNewContract(req.body.contractStatus ?? cur.contractStatus, v);
          const r = rowsOf<PolicyRowOut>(
            await tx.execute(sql`with up as (
                update app.policy set insurer_id = ${v.insurerId}, line = ${v.line}::app.insurance_line, product_name = ${v.productName.trim()},
                  policy_number = ${v.policyNumber}, contractor_customer_id = ${v.contractorCustomerId}, contractor_name = ${v.contractorName},
                  insured_customer_id = ${v.insuredCustomerId}, insured_name = ${v.insuredName}, premium_krw = ${v.premiumKrw},
                  contract_date = ${v.contractDate}::date, end_term_code = ${v.endTermCode}, end_term_text = ${v.endTermText},
                  payment_term_code = ${v.paymentTermCode}, payment_term_text = ${v.paymentTermText},
                  contract_status = coalesce(${req.body.contractStatus ?? null}, contract_status),
                  keep_status = coalesce(${req.body.keepStatus ?? null}, keep_status),
                  insurer_name = ${req.body.insurerName === undefined ? sql`insurer_name` : sql`${req.body.insurerName}`},
                  riders = ${req.body.riders === undefined ? sql`riders` : sql`${ridersJson(req.body.riders)}::jsonb`}
                where id = ${req.params.id} and version = ${req.body.version} and deleted_at is null returning *) select ${POLICY_COLS} from up p`),
          )[0];
          if (!r) {
            // 실패 원인은 처음 읽은 값이 아니라 지금 값으로 가린다(그사이 삭제 → 404, 다른 수정 → 409, 그 밖 → 403)
            const live = rowsOf<{ version: number; deleted: boolean }>(
              await tx.execute(
                sql`select version, deleted_at is not null as deleted from app.policy where id = ${req.params.id}`,
              ),
            )[0];
            if (!live || live.deleted) throw new HttpError(404, 'not_found', '보험내역을 찾을 수 없습니다.');
            throw new HttpError(
              live.version !== req.body.version ? 409 : 403,
              live.version !== req.body.version ? 'version_conflict' : 'forbidden',
              '수정할 수 없습니다.',
            );
          }
          return r;
        });
        return policyOut(row);
      },
    );

    // 증권 파일 연결·해제(FN-061). 파일은 브라우저가 암호화해 POST /files(policy_certificate)로 먼저 올린다. 이전 파일은 연결만 끊는다.
    app.put(
      '/policies/:id/certificate',
      {
        preHandler: pre,
        schema: {
          operationId: 'setPolicyCertificate',
          tags: ['policies'],
          params: Id,
          body: z.object({ version: z.number().int().positive(), fileId: z.uuid().nullable() }),
          response: { 200: PolicyOut },
        },
      },
      async (req) => {
        permit(req, 'policy.write', now());
        const { version, fileId } = req.body;
        // 고객 담당자의 증권 파일만: 다른 용도·다른 담당자의 파일을 걸면 담당자가 열지 못하거나 용도별 파기 규칙(0018)과 어긋난다
        const check = async (tx: Tx) => {
          const cur = rowsOf<{ version: number; owner: string; old: string | null }>(
            await tx.execute(sql`select p.version, c.owner_user_id as owner, p.certificate_file_id as old
                                   from app.policy p join app.customer c on c.id = p.customer_id
                                  where p.id = ${req.params.id} and p.deleted_at is null and c.deleted_at is null`),
          )[0];
          if (!cur) throw new HttpError(404, 'not_found', '보험내역을 찾을 수 없습니다.');
          if (cur.version !== version) throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
          if (!fileId) return { ...cur, key: null };
          const f = rowsOf<{ key: string }>(
            await tx.execute(sql`select storage_key as key from app.file_object where id = ${fileId} and deleted_at is null
                                  and purpose = 'policy_certificate' and owner_user_id = ${cur.owner}
                                  and mime in ('image/jpeg', 'image/png', 'application/pdf')`),
          )[0];
          if (!f) throw new HttpError(404, 'not_found', '증권 파일을 찾을 수 없습니다.');
          return { ...cur, key: f.key };
        };
        // 저장소 확인은 DB 연결을 잡지 않고 한 뒤, 쓰기 트랜잭션에서 조건을 다시 본다
        const { key } = await run(req, check);
        if (key && !(await deps.objectStore.exists(key)))
          throw new HttpError(409, 'documents_not_uploaded', '아직 올리지 않은 파일입니다.');
        const row = await run(req, async (tx) => {
          const cur = await check(tx);
          const r = rowsOf<PolicyRowOut>(
            await tx.execute(sql`with up as (update app.policy set certificate_file_id = ${fileId}::uuid
                where id = ${req.params.id} and version = ${version} and deleted_at is null returning *)
                select ${POLICY_COLS} from up p`),
          )[0];
          if (!r) {
            await check(tx); // 그 사이 바뀌었으면 404·409
            throw new HttpError(403, 'forbidden', '수정할 수 없습니다.');
          }
          // 떼거나 바꾸면 화면에서 이전 파일을 다시 걸 수 없으므로 어떤 파일이었는지 남긴다
          if (cur.old && cur.old !== fileId)
            await audit(tx, req, {
              action: 'delete',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'file_object',
              entityId: cur.old,
              meta: { reason: 'certificate_detached' },
            });
          return r;
        });
        return policyOut(row);
      },
    );

    app.delete(
      '/policies/:id',
      {
        preHandler: pre,
        schema: { operationId: 'deletePolicy', tags: ['policies'], params: Id, response: { 204: z.null() } },
      },
      async (req, reply) => {
        permit(req, 'policy.write', now());
        const n = await run(req, async (tx) => {
          const r = rowsOf<{ id: string }>(
            await tx.execute(
              sql`update app.policy set deleted_at = now() where id = ${req.params.id} and deleted_at is null returning id`,
            ),
          );
          if (r[0])
            await audit(tx, req, {
              action: 'delete',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'policy',
              entityId: r[0].id,
            });
          return r.length;
        });
        if (n !== 1) throw new HttpError(404, 'not_found', '보험내역을 찾을 수 없습니다.');
        return reply.status(204).send(null);
      },
    );
  };
}
