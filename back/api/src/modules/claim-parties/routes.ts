// 청구 당사자(FN-043 1단계, F09): 비민감 값만. 주민번호 13자리·신분증 암호문은 다루지 않는다(R9, sensitive 경로 몫).
// - 규칙은 shared 엔진: 역할·필수는 resolveParties(청구의 템플릿), 자동 채움 초안은 planClaimPartyPrefill(저장하지 않고 돌려준다)
// - 저장은 역할 전체 교체지만 바뀐 행만 쓴다: 같은 내용이면 서명이 무효가 되지 않는다(0024 트리거). 잠금 순서는 청구 행 → 당사자(0024)
// - 주민번호 앞 6자리·성별 자리는 응답·요청에 두지 않고, 고객을 고르면 서버가 그 고객에서 복사한다
// - 다른 고객으로 바꾸면 행을 새로 만든다(옛 사람의 값·암호문이 새 사람에게 남지 않게)
import { planClaimPartyPrefill } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { pgCause, type Tx } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import {
  deleteParty,
  findClaim,
  hasActiveCustomer,
  insertParty,
  listParties,
  listPrefillCustomers,
  listRelations,
  lockClaim,
  updateParty,
  type ClaimLite,
} from './repo.js';
import {
  checkAgainstTemplate,
  clipPrefillDraft,
  PartiesOut,
  PrefillOut,
  requirements,
  revisionOf,
  samePerson,
  SetPartiesBody,
  type Party,
} from './schemas.js';

function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pgCause(e);
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '이 청구의 당사자를 바꿀 권한이 없습니다.');
  if (c.code === 'P0001' && c.message?.includes('only draft'))
    throw new HttpError(409, 'claim_locked', '작성 중(draft) 상태에서만 수정할 수 있습니다.');
  if (c.code === '23503' || c.code === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

async function loadClaim(tx: Tx, id: string): Promise<ClaimLite> {
  const c = await findClaim(tx, id);
  if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
  return c;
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
    editable: c.status === 'draft' && c.writable,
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
        return run(req, async (tx) => out(await loadClaim(tx, req.params.id), await listParties(tx, req.params.id)));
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
          response: { 200: PrefillOut },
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
          const relations = await listRelations(tx, c.insuredCustomerId);
          const customers = await listPrefillCustomers(tx, c.insuredCustomerId, c.ownerUserId);
          const insured = customers.find((x) => x.id === c.insuredCustomerId);
          const r = insured
            ? planClaimPartyPrefill({
                tenantId: c.tenantId,
                parties: requirements(c, nowIso()),
                separateBeneficiary: Boolean(c.values.beneficiary_relation && c.values.beneficiary_relation !== 'self'),
                beneficiaryRelation:
                  typeof c.values.beneficiary_relation === 'string' ? c.values.beneficiary_relation : undefined,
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
            items: r.drafts.map(clipPrefillDraft),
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
          body: SetPartiesBody,
          response: { 200: PartiesOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        void reply.header('cache-control', 'no-store');
        return run(req, async (tx) => {
          // 잠금 순서(0024): 청구 행 → 당사자. 쓸 수 없는 청구는 RLS로 잠기지 않으며 아래에서 404·403을 가른다
          const locked = await lockClaim(tx, req.params.id);
          const c = await loadClaim(tx, req.params.id);
          if (!locked) throw new HttpError(403, 'forbidden', '이 청구의 당사자를 바꿀 권한이 없습니다.');
          if (c.status !== 'draft')
            throw new HttpError(409, 'claim_locked', '작성 중(draft) 상태에서만 수정할 수 있습니다.');
          const cur = await listParties(tx, c.id);
          if (revisionOf(cur) !== req.body.revision)
            throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
          const want: Party[] = req.body.items;
          checkAgainstTemplate(want, requirements(c, nowIso()));
          const before = new Map(cur.map((p) => [p.role, p]));
          // 새로 연결하는 고객만 활성 여부를 검사한다(이미 연결된 고객이 나중에 삭제돼도 다른 역할 수정이 막히지 않게)
          const ids = [
            ...new Set(
              want.flatMap((p) =>
                p.customerId && before.get(p.role)?.customerId !== p.customerId ? [p.customerId] : [],
              ),
            ),
          ];
          for (const id of ids) {
            if (!(await hasActiveCustomer(tx, id, c.ownerUserId)))
              throw new HttpError(400, 'invalid_party', '고를 수 없는 고객입니다(삭제되었거나 담당자가 다릅니다).');
          }
          for (const p of cur) if (!want.some((w) => w.role === p.role)) await deleteParty(tx, c.id, p.role);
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
              await updateParty(tx, c.id, p);
              continue;
            }
            if (b) await deleteParty(tx, c.id, p.role);
            await insertParty(tx, req.tenant!.tenantId, c.id, p);
          }
          return out(c, await listParties(tx, c.id));
        });
      },
    );
  };
}
