// 보조자 배정·대리 접속 승인(TASK-016 나머지, D-030). owner·admin만(member.manage), DB 정책(admin_write_*)이 최종 강제.
// - 보조자 배정: assistant가 planner의 고객·청구를 보조(0005 owner_visible이 배정을 본다). 역할이 맞는지는 API가 확인(DB는 구성원 역할을 보지 않음).
// - 대리 접속: 플랫폼 지원 담당자에게 최대 24시간 비민감 읽기 승인(자기 승인 금지·24시간 상한은 DB CHECK). 사유 원문은 감사 meta에 넣지 않는다.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { audit } from '../../audit.js';
import { rowsOf, pgCause } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

const iso = (s: string | null) => (s ? new Date(s).toISOString() : null);
const Pair = z.object({ assistantUserId: z.uuid(), plannerUserId: z.uuid() });
const Assignment = Pair.extend({ createdAt: z.string(), revokedAt: z.string().nullable() });
const Grant = z.object({
  id: z.uuid(),
  staffUserId: z.uuid(),
  approvedBy: z.uuid(),
  reason: z.string(),
  startsAt: z.string(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  active: z.boolean(),
});

export function memberRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctx = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const forbidden = (e: unknown) => {
    if (pgCause(e).code === '42501') throw new HttpError(403, 'forbidden', '권한이 없습니다.');
    throw e;
  };

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/tenant/assistant-assignments',
      {
        preHandler: pre,
        schema: {
          operationId: 'listAssistantAssignments',
          tags: ['tenant'],
          response: { 200: z.object({ items: z.array(Assignment) }) },
        },
      },
      async (req) => {
        permit(req, 'member.manage', now());
        const rows = await deps.db.tenant(ctx(req), async (tx) =>
          rowsOf<{ a: string; p: string; c: string; r: string | null }>(
            await tx.execute(sql`select assistant_user_id as a, planner_user_id as p, created_at::text as c, revoked_at::text as r
                                   from app.assistant_assignment order by created_at`),
          ),
        );
        return {
          items: rows.map((r) => ({
            assistantUserId: r.a,
            plannerUserId: r.p,
            createdAt: iso(r.c)!,
            revokedAt: iso(r.r),
          })),
        };
      },
    );

    app.post(
      '/tenant/assistant-assignments',
      {
        preHandler: pre,
        schema: { operationId: 'assignAssistant', tags: ['tenant'], body: Pair, response: { 201: Pair } },
      },
      async (req, reply) => {
        permit(req, 'member.manage', now());
        const { assistantUserId: a, plannerUserId: p } = req.body;
        await deps.db
          .tenant(ctx(req), async (tx) => {
            const roles = rowsOf<{ user_id: string; role: string }>(
              await tx.execute(sql`select user_id, role::text as role from app.membership
                                    where tenant_id = ${req.tenant!.tenantId} and status = 'active' and user_id in (${a}::uuid, ${p}::uuid)
                                    for share`),
            );
            const roleOf = (id: string) => roles.find((r) => r.user_id === id)?.role;
            // 팀장도 설계사 업무를 한다(0053: 팀장 = 플래너 권한 + 자기 팀 관리)
            if (roleOf(a) !== 'assistant' || !['planner', 'team_lead'].includes(roleOf(p) ?? ''))
              throw new HttpError(400, 'bad_roles', '보조자(assistant)와 설계사(planner) 구성원을 골라 주세요.');
            // 회수했던 배정은 되살리고, 없으면 새로 만든다(PK = 테넌트·보조자·설계사)
            const revived = rowsOf(
              await tx.execute(sql`update app.assistant_assignment set revoked_at = null
                                    where assistant_user_id = ${a} and planner_user_id = ${p} and revoked_at is not null returning 1`),
            ).length;
            if (!revived)
              await tx.execute(
                sql`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values (${req.tenant!.tenantId}, ${a}, ${p})`,
              );
            await audit(tx, req, {
              action: 'role_change',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'assistant_assignment',
              entityId: a,
              meta: { role: 'assistant', outcome: 'assigned' },
            });
          })
          .catch((e: unknown) => {
            if (pgCause(e).code === '23505') throw new HttpError(409, 'already_assigned', '이미 배정되어 있습니다.');
            forbidden(e);
          });
        return reply.status(201).send({ assistantUserId: a, plannerUserId: p });
      },
    );

    app.post(
      '/tenant/assistant-assignments/revoke',
      {
        preHandler: pre,
        schema: { operationId: 'revokeAssistantAssignment', tags: ['tenant'], body: Pair, response: { 204: z.null() } },
      },
      async (req, reply) => {
        permit(req, 'member.manage', now());
        const n = await deps.db
          .tenant(ctx(req), async (tx) => {
            const rows = rowsOf(
              await tx.execute(sql`update app.assistant_assignment set revoked_at = now()
                                    where assistant_user_id = ${req.body.assistantUserId} and planner_user_id = ${req.body.plannerUserId}
                                      and revoked_at is null returning 1`),
            );
            if (rows.length)
              await audit(tx, req, {
                action: 'role_change',
                tenantId: req.tenant!.tenantId,
                actorId: req.auth!.sub,
                entityType: 'assistant_assignment',
                entityId: req.body.assistantUserId,
                meta: { role: 'assistant', outcome: 'revoked' },
              });
            return rows.length;
          })
          .catch(forbidden);
        if (n !== 1) throw new HttpError(404, 'not_found', '배정을 찾을 수 없습니다.');
        return reply.status(204).send(null);
      },
    );

    app.get(
      '/tenant/support-access',
      {
        preHandler: pre,
        schema: {
          operationId: 'listSupportAccess',
          tags: ['tenant'],
          response: { 200: z.object({ items: z.array(Grant) }) },
        },
      },
      async (req) => {
        permit(req, 'member.manage', now());
        const rows = await deps.db.tenant(ctx(req), async (tx) =>
          rowsOf<{
            id: string;
            s: string;
            a: string;
            reason: string;
            st: string;
            ex: string;
            rv: string | null;
            active: boolean;
          }>(
            await tx.execute(sql`select id, staff_user_id as s, approved_by as a, reason, starts_at::text as st, expires_at::text as ex, revoked_at::text as rv,
                                        (revoked_at is null and now() >= starts_at and now() < expires_at) as active
                                   from app.support_access_grant order by starts_at desc`),
          ),
        );
        return {
          items: rows.map((r) => ({
            id: r.id,
            staffUserId: r.s,
            approvedBy: r.a,
            reason: r.reason,
            startsAt: iso(r.st)!,
            expiresAt: iso(r.ex)!,
            revokedAt: iso(r.rv),
            active: r.active,
          })),
        };
      },
    );

    app.post(
      '/tenant/support-access',
      {
        preHandler: pre,
        schema: {
          operationId: 'grantSupportAccess',
          tags: ['tenant'],
          body: z.object({
            staffUserId: z.uuid(),
            reason: z.string().trim().min(2).max(200),
            hours: z.number().int().min(1).max(24),
          }),
          response: { 201: z.object({ id: z.uuid(), expiresAt: z.string() }) },
        },
      },
      async (req, reply) => {
        permit(req, 'member.manage', now());
        const b = req.body;
        const g = await deps.db
          .tenant(ctx(req), async (tx) => {
            const r = rowsOf<{ id: string; ex: string }>(
              await tx.execute(sql`insert into app.support_access_grant (tenant_id, staff_user_id, approved_by, reason, starts_at, expires_at)
                                    values (${req.tenant!.tenantId}, ${b.staffUserId}, ${req.auth!.sub}, ${b.reason}, now(), now() + make_interval(hours => ${b.hours}))
                                    returning id, expires_at::text as ex`),
            )[0]!;
            await audit(tx, req, {
              action: 'support_access',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'support_access_grant',
              entityId: r.id,
              meta: { outcome: 'granted' },
            });
            return r;
          })
          .catch((e: unknown) => {
            const c = pgCause(e).code;
            if (c === '23514')
              throw new HttpError(400, 'bad_grant', '본인에게는 승인할 수 없고, 기간은 24시간 이내여야 합니다.');
            if (c === '23503') throw new HttpError(404, 'not_found', '지원 담당자를 찾을 수 없습니다.');
            return forbidden(e);
          });
        return reply.status(201).send({ id: g!.id, expiresAt: iso(g!.ex)! });
      },
    );

    app.post(
      '/tenant/support-access/:id/revoke',
      {
        preHandler: pre,
        schema: {
          operationId: 'revokeSupportAccess',
          tags: ['tenant'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'member.manage', now());
        const n = await deps.db
          .tenant(ctx(req), async (tx) => {
            const rows = rowsOf(
              await tx.execute(
                sql`update app.support_access_grant set revoked_at = now() where id = ${req.params.id} and revoked_at is null returning 1`,
              ),
            );
            if (rows.length)
              await audit(tx, req, {
                action: 'support_access',
                tenantId: req.tenant!.tenantId,
                actorId: req.auth!.sub,
                entityType: 'support_access_grant',
                entityId: req.params.id,
                meta: { outcome: 'revoked' },
              });
            return rows.length;
          })
          .catch(forbidden);
        if (n !== 1) throw new HttpError(404, 'not_found', '회수할 승인이 없습니다.');
        return reply.status(204).send(null);
      },
    );
  };
}
