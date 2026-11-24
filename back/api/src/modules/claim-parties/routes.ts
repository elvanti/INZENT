// 청구 당사자(FN-043 1단계, F09): 비민감 값만. 주민번호 13자리·신분증 암호문은 다루지 않는다(R9, sensitive 경로 몫).
// - 규칙은 shared 엔진: 역할·필수는 resolveParties(청구의 템플릿), 자동 채움 초안은 planClaimPartyPrefill(저장하지 않고 돌려준다)
// - 저장은 역할 전체 교체지만 바뀐 행만 쓴다: 같은 내용이면 서명이 무효가 되지 않는다(0024 트리거). 잠금 순서는 청구 행 → 당사자(0024)
// - 주민번호 앞 6자리·성별 자리는 응답·요청에 두지 않고, 고객을 고르면 서버가 그 고객에서 복사한다
// - 다른 고객으로 바꾸면 행을 새로 만든다(옛 사람의 값·암호문이 새 사람에게 남지 않게)
import { createHash } from 'node:crypto';
import {
  deriveClaimPrefillContext,
  PARTY_ROLES,
  parseTemplate,
  planClaimPartyPrefill,
  resolveParties,
  type PartyRequirement,
  type PrefillCustomer,
  type PrefillRelation,
} from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { rowsOf, type Tx } from '../../db.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

const Role = z.enum(PARTY_ROLES);
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((s) => !s.includes('\u0000'), '쓸 수 없는 문자가 있습니다.')
    .transform((s) => s || null)
    .nullable()
    .default(null);
const PartyIn = z.object({
  role: Role,
  sameAsRole: Role.nullable().default(null),
  customerId: z.uuid().nullable().default(null),
  name: text(100),
  phone: z
    .string()
    .transform((s) => s.replace(/\D/g, '') || null)
    .refine((s) => s === null || /^[0-9]{8,12}$/.test(s), '전화번호는 숫자 8~12자리입니다.')
    .nullable()
    .default(null),
  relationCode: text(20),
  jobText: text(100),
  workplace: text(100),
  address: text(300),
});
const PartyOut = z.object({
  role: Role,
  sameAsRole: Role.nullable(),
  customerId: z.uuid().nullable(),
  name: z.string().nullable(),
  phone: z.string().nullable(),
  relationCode: z.string().nullable(),
  jobText: z.string().nullable(),
  workplace: z.string().nullable(),
  address: z.string().nullable(),
});
type Party = z.infer<typeof PartyOut>;
const RequirementOut = z.object({
  role: Role,
  label: z.string(),
  required: z.boolean(),
  sameAs: z.array(Role),
});
const PartiesOut = z.object({
  roles: z.array(RequirementOut),
  items: z.array(PartyOut),
  /** 저장할 때 되돌려 보내는 값. 그 사이 다른 곳에서 바뀌었으면 409 */
  revision: z.string(),
  editable: z.boolean(),
});

const cause = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};
function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = cause(e);
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '이 청구의 당사자를 바꿀 권한이 없습니다.');
  if (c.code === 'P0001' && c.message?.includes('only draft'))
    throw new HttpError(409, 'claim_locked', '작성 중(draft) 상태에서만 수정할 수 있습니다.');
  if (c.code === '23503' || c.code === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

interface ClaimLite {
  id: string;
  tenantId: string;
  ownerUserId: string;
  status: string;
  insuredCustomerId: string | null;
  accidentDate: string | null;
  values: Record<string, unknown>;
  schema: unknown;
  insuredBirthDate: string | null;
}

async function loadClaim(tx: Tx, id: string): Promise<ClaimLite> {
  const c = rowsOf<ClaimLite>(
    await tx.execute(sql`select c.id, c.tenant_id as "tenantId", c.owner_user_id as "ownerUserId", c.status::text as status,
        c.insured_customer_id as "insuredCustomerId", c.accident_date::text as "accidentDate", c.values, t.schema,
        (select cu.birth_date::text from app.customer cu where cu.id = c.insured_customer_id) as "insuredBirthDate"
      from app.claim c join ref.claim_template t on t.id = c.template_id where c.id = ${id} and c.deleted_at is null`),
  )[0];
  if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
  return c;
}

function requirements(c: ClaimLite, nowIso: string): PartyRequirement[] {
  const p = parseTemplate(c.schema, { lines: 'any' });
  if (!p.ok) throw new HttpError(500, 'template_broken', '청구 양식 정의가 올바르지 않습니다.');
  const context = deriveClaimPrefillContext({
    insuredBirthDate: c.insuredBirthDate,
    accidentDate: c.accidentDate,
    now: nowIso,
  });
  return resolveParties(p.template, c.values as never, context as never);
}

async function loadParties(tx: Tx, claimId: string): Promise<Party[]> {
  return rowsOf<Party>(
    await tx.execute(sql`select role::text as role, same_as_role::text as "sameAsRole", customer_id as "customerId", name, phone,
        relation_code as "relationCode", job_text as "jobText", workplace, address
      from app.claim_party where claim_id = ${claimId} order by role`),
  );
}
const revisionOf = (items: Party[]) =>
  createHash('sha256')
    .update(JSON.stringify(items.map((p) => PARTY_KEYS.map((k) => p[k]))))
    .digest('base64url')
    .slice(0, 22);
const PARTY_KEYS = [
  'role',
  'sameAsRole',
  'customerId',
  'name',
  'phone',
  'relationCode',
  'jobText',
  'workplace',
  'address',
] as const satisfies readonly (keyof Party)[];
const samePerson = (a: Party, b: Party) => PARTY_KEYS.every((k) => a[k] === b[k]);

/** 역할·동일 규칙(템플릿) 검사. 필수 누락은 저장을 막지 않는다(작성 중 저장) */
function checkAgainstTemplate(items: Party[], reqs: PartyRequirement[]) {
  const byRole = new Map(reqs.map((r) => [r.role, r]));
  if (new Set(items.map((p) => p.role)).size !== items.length)
    throw new HttpError(400, 'invalid_party', '같은 역할이 두 번 있습니다.');
  for (const p of items) {
    const r = byRole.get(p.role);
    if (!r) throw new HttpError(400, 'invalid_party', `이 청구 양식에 없는 역할입니다: ${p.role}`);
    if (p.sameAsRole) {
      if (!r.same_as.includes(p.sameAsRole))
        throw new HttpError(400, 'invalid_party', `${r.label}은(는) 그 역할과 동일로 둘 수 없습니다.`);
      const target = items.find((x) => x.role === p.sameAsRole);
      // 동일의 동일은 허용하지 않는다(고리·빈 대상 방지)
      if (!target || target.sameAsRole)
        throw new HttpError(400, 'invalid_party', `${r.label}이(가) 가리키는 역할의 정보가 없습니다.`);
      if (PARTY_KEYS.some((k) => k !== 'role' && k !== 'sameAsRole' && p[k] !== null))
        throw new HttpError(400, 'invalid_party', '"동일"로 둔 역할에는 다른 값을 적을 수 없습니다.');
    } else if (!p.name) throw new HttpError(400, 'invalid_party', `${r.label}의 이름을 적어 주세요.`);
  }
}

export function claimPartyRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) =>
    deps.db
      .tenant({ tenantId: req.tenant!.tenantId, userId: req.auth!.sub, role: req.tenant!.role }, fn)
      .catch(mapDbError);
  const nowIso = () => new Date(now()).toISOString();
  const out = (c: ClaimLite, items: Party[]) => ({
    roles: requirements(c, nowIso()).map((r) => ({
      role: r.role,
      label: r.label,
      required: r.required,
      sameAs: r.same_as,
    })),
    items,
    revision: revisionOf(items),
    editable: c.status === 'draft',
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    const Id = z.object({ id: z.uuid() });

    app.get(
      '/claims/:id/parties',
      {
        preHandler: pre,
        schema: { operationId: 'listClaimParties', tags: ['claims'], params: Id, response: { 200: PartiesOut } },
      },
      async (req, reply) => {
        permit(req, 'claim.read', now());
        void reply.header('cache-control', 'no-store');
        return run(req, async (tx) => out(await loadClaim(tx, req.params.id), await loadParties(tx, req.params.id)));
      },
    );

    // 자동 채움 초안: 피보험자 고객과 그 관계에서. 저장하지 않는다(화면이 빈 칸만 채워 보여 준다)
    app.get(
      '/claims/:id/party-prefill',
      {
        preHandler: pre,
        schema: {
          operationId: 'prefillClaimParties',
          tags: ['claims'],
          params: Id,
          response: {
            200: z.object({
              items: z.array(PartyOut),
              notices: z.array(z.object({ role: Role, code: z.string(), message: z.string() })),
            }),
          },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.read', now());
        void reply.header('cache-control', 'no-store');
        return run(req, async (tx) => {
          const c = await loadClaim(tx, req.params.id);
          if (!c.insuredCustomerId)
            throw new HttpError(
              409,
              'no_insured_customer',
              '피보험자를 등록된 고객으로 고른 청구만 자동으로 채울 수 있습니다.',
            );
          const relations = rowsOf<PrefillRelation>(
            await tx.execute(sql`select customer_id as "customerId", related_customer_id as "relatedCustomerId", relation_code as "relationCode"
                                   from app.customer_relation where customer_id = ${c.insuredCustomerId}`),
          );
          // 청구 담당자의 고객만(0007 RLS와 같은 규칙: 다른 담당자의 고객은 당사자로 저장할 수 없다)
          const customers = rowsOf<PrefillCustomer>(
            await tx.execute(sql`select id, tenant_id as "tenantId", deleted_at::text as "deletedAt", name, phone, birth_date::text as "birthDate",
                null::text as "rrnFront6", null::text as "rrnBack1", false as "hasRrnEnc", job_code as "jobCode", job_text as "jobText",
                workplace_name as "workplaceName", home_address as "homeAddress", home_address_detail as "homeAddressDetail"
              from app.customer where owner_user_id = ${c.ownerUserId} and deleted_at is null
                and (id = ${c.insuredCustomerId} or id in (select related_customer_id from app.customer_relation where customer_id = ${c.insuredCustomerId}))`),
          );
          const insured = customers.find((x) => x.id === c.insuredCustomerId);
          const r = insured
            ? planClaimPartyPrefill({
                tenantId: c.tenantId,
                parties: requirements(c, nowIso()),
                insured,
                customers,
                relations,
              })
            : null;
          if (!r?.ok)
            throw new HttpError(
              409,
              'no_insured_customer',
              '피보험자 고객을 쓸 수 없습니다(삭제되었거나 담당자가 다릅니다).',
            );
          return {
            items: r.drafts.map((d) => ({
              role: d.role,
              sameAsRole: d.sameAsRole,
              customerId: d.customerId,
              name: d.name,
              phone: d.phone,
              relationCode: d.relationCode,
              jobText: d.jobText,
              workplace: d.workplace,
              address: d.address,
            })),
            notices: r.notices,
          };
        });
      },
    );

    app.put(
      '/claims/:id/parties',
      {
        preHandler: pre,
        schema: {
          operationId: 'setClaimParties',
          tags: ['claims'],
          params: Id,
          body: z.object({ revision: z.string().max(64), items: z.array(PartyIn).max(PARTY_ROLES.length) }),
          response: { 200: PartiesOut },
        },
      },
      async (req) => {
        permit(req, 'claim.write', now());
        return run(req, async (tx) => {
          // 쓸 수 없는 청구는 RLS로 0행(잠그지 않음) → 아래에서 404·403
          const locked = rowsOf<{ id: string }>(
            await tx.execute(
              sql`select id from app.claim where id = ${req.params.id} and deleted_at is null for no key update`,
            ),
          )[0];
          const c = await loadClaim(tx, req.params.id);
          if (!locked) throw new HttpError(403, 'forbidden', '이 청구의 당사자를 바꿀 권한이 없습니다.');
          if (c.status !== 'draft')
            throw new HttpError(409, 'claim_locked', '작성 중(draft) 상태에서만 수정할 수 있습니다.');
          const cur = await loadParties(tx, c.id);
          if (revisionOf(cur) !== req.body.revision)
            throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
          const want: Party[] = req.body.items;
          checkAgainstTemplate(want, requirements(c, nowIso()));
          const ids = [...new Set(want.flatMap((p) => (p.customerId ? [p.customerId] : [])))];
          for (const id of ids) {
            const ok = rowsOf<{ id: string }>(
              await tx.execute(
                sql`select id from app.customer where id = ${id} and owner_user_id = ${c.ownerUserId} and deleted_at is null`,
              ),
            )[0];
            if (!ok)
              throw new HttpError(400, 'invalid_party', '고를 수 없는 고객입니다(삭제되었거나 담당자가 다릅니다).');
          }
          const before = new Map(cur.map((p) => [p.role, p]));
          const drop = (role: string) =>
            tx.execute(sql`delete from app.claim_party where claim_id = ${c.id} and role = ${role}::app.party_role`);
          for (const p of cur) if (!want.some((w) => w.role === p.role)) await drop(p.role);
          for (const p of want) {
            const b = before.get(p.role);
            if (b && samePerson(b, p)) continue;
            // 같은 고객이면 고치고, 다른 사람이 되면(고객·동일·이름만 있는 사람의 이름 변경) 행을 새로 만든다
            const keep =
              b &&
              b.customerId === p.customerId &&
              b.sameAsRole === p.sameAsRole &&
              (p.customerId || b.name === p.name);
            if (keep) {
              await tx.execute(sql`update app.claim_party set name = ${p.name}, phone = ${p.phone}, relation_code = ${p.relationCode},
                  job_text = ${p.jobText}, workplace = ${p.workplace}, address = ${p.address}
                where claim_id = ${c.id} and role = ${p.role}::app.party_role`);
              continue;
            }
            if (b) await drop(p.role);
            await tx.execute(sql`insert into app.claim_party (tenant_id, claim_id, role, same_as_role, customer_id, name, rrn_front6, rrn_back1,
                phone, relation_code, job_text, workplace, address)
              values (${req.tenant!.tenantId}, ${c.id}, ${p.role}::app.party_role, ${p.sameAsRole}::app.party_role, ${p.customerId}::uuid, ${p.name},
                (select rrn_front6 from app.customer where id = ${p.customerId}::uuid), (select rrn_back1 from app.customer where id = ${p.customerId}::uuid),
                ${p.phone}, ${p.relationCode}, ${p.jobText}, ${p.workplace}, ${p.address})`);
          }
          return out(c, await loadParties(tx, c.id));
        });
      },
    );
  };
}
