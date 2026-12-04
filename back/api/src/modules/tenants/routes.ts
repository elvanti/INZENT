// 내 정보·조직 전환·기능 플래그·구성원·초대(TASK-016). DB 정책·트리거(D-026·D-027·D-030)가 최종 강제하고,
// API는 권한 카탈로그(shared rbac)로 먼저 막아 의미 있는 오류를 준다. 다른 조직의 대상은 404(존재 여부 노출 금지).
import { canChangeMemberRole, ROLE_CHANGE_DENIED_MESSAGES } from '@bozone/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { ACCESS_TTL_SEC } from '../../auth/config.js';
import { newToken } from '@bozone/server-core';
import { signJwt } from '../../auth/jwt.js';
import { audit } from '../../audit.js';
import { rowsOf, pgCause } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { myLegalStatus } from '../legal/index.js';

const Role = z.enum(['owner', 'admin', 'planner', 'assistant']);
/** 역할별로 낼 수 있는(= 교체할 수 있는) 초대 역할. DB 정책 admin_write_ins(0002)·D-030 과 같다 */
const INVITABLE_BY: Partial<Record<string, readonly string[]>> = {
  owner: ['admin', 'planner', 'assistant'],
  admin: ['planner', 'assistant'],
};
const INVITE_TTL_DAYS = 7;
/** 숫자 8~15자리(+ - ( ) 공백 허용). 빈 문자열은 지우기 */
const PlannerPhone = z
  .string()
  .max(40)
  .refine(
    (v) => v.trim() === '' || (/^[0-9+\-() ]+$/.test(v) && /^(\D*\d){8,15}\D*$/.test(v)),
    '전화번호 형식이 아닙니다.',
  );

export function tenantRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  return async (app) => {
    const authed = requireAccess(deps.jwtSecret, now, deps.db);
    const inTenant = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/me',
      {
        preHandler: authed,
        schema: {
          operationId: 'getMe',
          tags: ['me'],
          response: {
            200: z.object({
              /** phone: 설계사 본인 연락처(증권 바인더 속지 등에 자동으로 들어간다). 없으면 null */
              user: z.object({ id: z.uuid(), email: z.string(), name: z.string(), phone: z.string().nullable() }),
              activeTenantId: z.uuid().nullable(),
              memberships: z.array(
                z.object({ tenantId: z.uuid(), tenantName: z.string(), kind: z.string(), role: Role }),
              ),
              /** 화면이 다음 할 일(2단계 인증 등록·기기 키 등록·재인증)을 고르는 데 쓰는 상태. 비밀 값은 없다 */
              security: z.object({
                totpEnabled: z.boolean(),
                keySetupDoneAt: z.string().nullable(),
                sessionDeviceId: z.uuid().nullable(),
                mfaAt: z.number().int().nullable(),
              }),
              /** 시행 중인 약관·처리방침·위탁 문서에 동의(재동의)가 필요하다(FN-070). 화면이 동의 화면을 먼저 띄운다 */
              legalPending: z.boolean(),
            }),
          },
        },
      },
      async (req) => {
        const a = req.auth!;
        return deps.db.user(a.sub, async (tx) => {
          const u = rowsOf<{
            id: string;
            email: string;
            name: string;
            phone: string | null;
            ks: string | null;
            totp: boolean;
          }>(
            await tx.execute(sql`select u.id, u.email::text as email, u.name, u.phone, u.key_setup_done_at::text as ks,
                                        exists (select 1 from app.user_totp t where t.user_id = u.id and t.confirmed_at is not null and t.disabled_at is null) as totp
                                   from app.app_user u where u.id = ${a.sub}`),
          )[0]!;
          const ms = rowsOf<{ tenantId: string; tenantName: string; kind: string; role: z.infer<typeof Role> }>(
            await tx.execute(sql`select m.tenant_id as "tenantId", t.name as "tenantName", t.kind, m.role::text as role
                                   from app.membership m join app.tenant t on t.id = m.tenant_id
                                  where m.user_id = ${a.sub} and m.status = 'active' and t.status = 'active' order by t.name`),
          );
          return {
            user: { id: u.id, email: u.email, name: u.name, phone: u.phone },
            activeTenantId: a.tid,
            memberships: ms,
            security: {
              totpEnabled: u.totp,
              keySetupDoneAt: u.ks ? new Date(u.ks).toISOString() : null,
              sessionDeviceId: a.dev ?? null,
              mfaAt: a.mfa_at ?? null,
            },
            legalPending: (await myLegalStatus(tx, a.sub, new Date(now()).toISOString())).pending,
          };
        });
      },
    );

    // 내 연락처 고치기. 정책 self_update(0002)가 본인 행만 허용한다
    app.patch(
      '/me/profile',
      {
        preHandler: authed,
        schema: {
          operationId: 'updateMyProfile',
          tags: ['me'],
          body: z.object({ phone: PlannerPhone.nullable() }),
          response: { 200: z.object({ phone: z.string().nullable() }) },
        },
      },
      async (req) => {
        const phone = req.body.phone?.trim() || null;
        await deps.db.user(req.auth!.sub, (tx) =>
          tx.execute(sql`update app.app_user set phone = ${phone} where id = ${req.auth!.sub}`),
        );
        return { phone };
      },
    );

    // 조직 전환: 세션의 active_tenant_id를 바꾸고(정책이 active membership만 허용) tid가 든 새 access를 준다.
    app.post(
      '/me/active-tenant',
      {
        preHandler: authed,
        schema: {
          operationId: 'switchTenant',
          tags: ['me'],
          body: z.object({ tenantId: z.uuid() }),
          response: { 200: z.object({ accessToken: z.string(), expiresIn: z.number().int() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        let n = 0;
        try {
          n = await deps.db.user(
            a.sub,
            async (tx) =>
              rowsOf<{ id: string }>(
                await tx.execute(sql`update app.auth_session set active_tenant_id = ${req.body.tenantId}
                                    where id = ${a.sid} and revoked_at is null returning id`),
              ).length,
          );
        } catch (e) {
          if (pgCause(e).code !== '42501') throw e;
        }
        if (n !== 1) throw new HttpError(403, 'not_member', '이 조직의 구성원이 아닙니다.');
        const iat = Math.floor(now() / 1000);
        return {
          accessToken: signJwt(deps.jwtSecret, { ...a, tid: req.body.tenantId, iat, exp: iat + ACCESS_TTL_SEC }),
          expiresIn: ACCESS_TTL_SEC,
        };
      },
    );

    // D-027: 읽기만. 플래그 쓰기 API는 없다(운영자·시드만).
    app.get(
      '/me/features',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'getFeatures',
          tags: ['me'],
          response: { 200: z.object({ features: z.record(z.string(), z.boolean()) }) },
        },
      },
      async (req) => {
        const t = req.tenant!;
        const rows = await deps.db.tenant({ tenantId: t.tenantId, userId: req.auth!.sub, role: t.role }, async (tx) =>
          rowsOf<{ key: string; on: boolean }>(
            await tx.execute(
              sql`select f.key, app.feature_enabled(${t.tenantId}, f.key) as on from ref.feature_flag f order by f.key`,
            ),
          ),
        );
        return { features: Object.fromEntries(rows.map((r) => [r.key, r.on])) };
      },
    );

    app.get(
      '/tenant/members',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'listMembers',
          tags: ['tenant'],
          response: {
            200: z.object({
              members: z.array(
                z.object({ userId: z.uuid(), name: z.string(), email: z.string(), role: Role, status: z.string() }),
              ),
            }),
          },
        },
      },
      async (req) => {
        const t = req.tenant!;
        const members = await deps.db.tenant(
          { tenantId: t.tenantId, userId: req.auth!.sub, role: t.role },
          async (tx) =>
            rowsOf<{ userId: string; name: string; email: string; role: z.infer<typeof Role>; status: string }>(
              await tx.execute(sql`select m.user_id as "userId", u.name, u.email::text as email, m.role::text as role, m.status
                                   from app.membership m join app.app_user u on u.id = m.user_id
                                  where m.tenant_id = ${t.tenantId} and m.status = 'active' order by u.name`),
            ),
        );
        return { members };
      },
    );

    // 역할 변경(D-030): owner 부여·회수 금지(소유권 이전 함수 전용), 자기 역할 변경 금지, admin은 planner↔assistant만 — DB 트리거가 최종.
    app.patch(
      '/tenant/members/:userId',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'changeMemberRole',
          tags: ['tenant'],
          params: z.object({ userId: z.uuid() }),
          body: z.object({ role: Role }),
          response: { 200: z.object({ userId: z.uuid(), role: Role }) },
        },
      },
      async (req) => {
        const t = req.tenant!;
        permit(req, 'member.manage', now());
        let n: number;
        try {
          n = await deps.db.tenant({ tenantId: t.tenantId, userId: req.auth!.sub, role: t.role }, async (tx) => {
            const cur = rowsOf<{ role: string }>(
              await tx.execute(sql`select role::text as role from app.membership
                                    where tenant_id = ${t.tenantId} and user_id = ${req.params.userId} and status = 'active'`),
            )[0];
            if (!cur) return 0;
            // shared 규칙으로 먼저 막는다(사유별 403). 트리거 app.membership_guard가 최종.
            const d = canChangeMemberRole({
              actorRole: t.role,
              actorUserId: req.auth!.sub,
              targetUserId: req.params.userId,
              targetCurrentRole: cur.role,
              nextRole: req.body.role,
            });
            if (!d.allowed) throw new HttpError(403, 'forbidden', ROLE_CHANGE_DENIED_MESSAGES[d.reason]);
            const rows = rowsOf<{ user_id: string }>(
              await tx.execute(sql`update app.membership set role = ${req.body.role}::app.tenant_role
                                    where tenant_id = ${t.tenantId} and user_id = ${req.params.userId} and status = 'active'
                                  returning user_id`),
            );
            if (rows.length === 1)
              await audit(tx, req, {
                action: 'role_change',
                tenantId: t.tenantId,
                actorId: req.auth!.sub,
                entityType: 'membership_user',
                entityId: req.params.userId,
                meta: { to_role: req.body.role },
              });
            return rows.length;
          });
        } catch (e) {
          const c = pgCause(e).code;
          if (c === '42501' || c === 'P0001' || c === '23505')
            throw new HttpError(403, 'forbidden', '이 역할 변경은 허용되지 않습니다.');
          throw e;
        }
        if (n !== 1) throw new HttpError(404, 'not_found', '구성원을 찾을 수 없습니다.');
        return { userId: req.params.userId, role: req.body.role };
      },
    );

    // 초대(D-026): owner·admin만, owner 역할 초대 없음(admin은 planner·assistant만 — DB 정책). 토큰은 메일 링크 #fragment에만.
    app.post(
      '/tenant/invitations',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'createInvitation',
          tags: ['tenant'],
          body: z.object({
            email: z.string().trim().toLowerCase().email().max(254),
            role: z.enum(['admin', 'planner', 'assistant']),
          }),
          response: {
            201: z.object({
              invitationId: z.uuid(),
              expiresAt: z.string(),
              /** false 면 초대는 만들었지만 메일 발송이 실패했다. 같은 요청을 다시 보내면 새 링크로 재발송한다(I-3) */
              mailSent: z.boolean(),
            }),
          },
        },
      },
      async (req, reply) => {
        const t = req.tenant!;
        permit(req, 'member.invite', now());
        const tok = newToken();
        let row: { id: string; expires_at: string } | undefined;
        try {
          row = await deps.db.tenant({ tenantId: t.tenantId, userId: req.auth!.sub, role: t.role }, async (tx) => {
            // 멱등(I-3): 같은 조직·이메일의 수락 전 초대는 1개(0019 invitation_one_pending). 다시 요청하면 이전 대기 초대(만료 포함)를
            // 지우고 새 토큰으로 다시 낸다. 토큰은 해시만 저장해 이전 링크를 다시 보낼 수 없으므로 회전이 곧 재발송이고,
            // 이전 링크는 이 시점에 무효가 된다(유효 링크는 언제나 최신 1개)
            // 교체도 초대 권한 범위(D-030) 안에서만: admin 은 planner·assistant 초대만 낼 수 있으므로, 그 밖의 대기 초대(owner 가 낸 admin
            // 초대)는 admin 이 지우거나 바꾸지 못한다(review/R17-0018_review.md R17-2)
            // 같은 조직·이메일의 초대 쓰기를 직렬화: 확인과 삭제 사이에 owner 의 admin 초대가 커밋되면 확인은 놓치고 삭제는 지운다
            await tx.execute(
              sql`select pg_advisory_xact_lock(hashtextextended(${`bz:invite:${t.tenantId}:${req.body.email.toLowerCase()}`}, 0))`,
            );
            const pending = rowsOf<{ role: string }>(
              await tx.execute(sql`select role::text as role from app.invitation
                where tenant_id = ${t.tenantId} and email = ${req.body.email} and accepted_at is null`),
            );
            if (pending.some((p) => !INVITABLE_BY[t.role]?.includes(p.role)))
              throw new HttpError(
                403,
                'forbidden',
                '이 이메일에는 관리자 초대가 대기 중입니다. 소유자만 바꿀 수 있습니다.',
              );
            const replaced = rowsOf<{ id: string }>(
              await tx.execute(sql`delete from app.invitation
                where tenant_id = ${t.tenantId} and email = ${req.body.email} and accepted_at is null returning id`),
            ).length;
            const inv = rowsOf<{ id: string; expires_at: string }>(
              await tx.execute(sql`insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
                                   values (${t.tenantId}, ${req.body.email}, ${req.body.role}::app.tenant_role, ${tok.hash}::bytea,
                                           now() + make_interval(days => ${INVITE_TTL_DAYS}), ${req.auth!.sub})
                                   returning id, expires_at::text`),
            )[0]!;
            // email은 개인정보라 감사 meta에 넣지 않는다(초대 id로 추적)
            await audit(tx, req, {
              action: 'member_invite',
              tenantId: t.tenantId,
              actorId: req.auth!.sub,
              entityType: 'invitation',
              entityId: inv.id,
              meta: { role: req.body.role, ...(replaced ? { outcome: 'resent' } : {}) },
            });
            return inv;
          });
        } catch (e) {
          if (pgCause(e).code === '42501') throw new HttpError(403, 'forbidden', '이 역할로 초대할 수 없습니다.');
          // 같은 초대 두 건이 동시에 들어온 경우(한쪽이 먼저 커밋). 먼저 커밋된 초대가 유효하다
          if (
            pgCause(e).code === '23505' &&
            (e as { cause?: { constraint?: string } }).cause?.constraint === 'invitation_one_pending'
          )
            throw new HttpError(
              409,
              'invitation_pending',
              '같은 초대를 방금 보냈습니다. 잠시 뒤 목록을 확인해 주세요.',
            );
          throw e;
        }
        // 메일은 커밋 뒤 기다려 보낸다(R42: 관리자가 실패를 알아야 다시 보낼 수 있다). 실패하면 초대·감사 행은 남지만 링크는 아무에게도
        // 전달되지 않았으므로 쓸 수 없다. 응답 mailSent=false 로 알리고(5xx 는 오류 처리기가 internal_error 로 가려 관리자가 구분할 수 없다),
        // 같은 요청을 다시 보내면 위 회전으로 새 링크가 발송된다(초대는 쌓이지 않는다)
        let mailSent = true;
        try {
          await deps.mailer.send({
            to: req.body.email,
            subject: '[보존] 조직 초대',
            text: `조직에 초대되었습니다. ${INVITE_TTL_DAYS}일 안에 아래 링크로 수락해 주세요.\n${deps.webBaseUrl}/invite#token=${tok.raw}`,
          });
        } catch (e) {
          req.log.warn({ mailErrorCode: (e as { code?: unknown })?.code ?? 'unknown' }, 'invitation mail failed');
          mailSent = false;
        }
        return reply
          .status(201)
          .send({ invitationId: row!.id, expiresAt: new Date(row!.expires_at).toISOString(), mailSent });
      },
    );

    // 감사 열람(TASK-017): owner·admin은 조직 전체, 그 외는 본인 행위만 — DB 정책(audit_read)이 최종.
    app.get(
      '/audit',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'listAudit',
          tags: ['tenant'],
          querystring: z.object({
            before: z.coerce.number().int().positive().optional(),
            limit: z.coerce.number().int().min(1).max(100).default(50),
          }),
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  id: z.number().int(),
                  action: z.string(),
                  actorType: z.string(),
                  actorId: z.uuid().nullable(),
                  entityType: z.string().nullable(),
                  entityId: z.uuid().nullable(),
                  at: z.string(),
                  meta: z.record(z.string(), z.unknown()),
                }),
              ),
              nextBefore: z.number().int().nullable(),
            }),
          },
        },
      },
      async (req) => {
        const t = req.tenant!;
        if (
          !['audit.read', 'audit.read_self'].some((p) => {
            try {
              permit(req, p, now());
              return true;
            } catch {
              return false;
            }
          })
        )
          throw new HttpError(403, 'forbidden', '권한이 없습니다.');
        const { before, limit } = req.query;
        const items = await deps.db.tenant({ tenantId: t.tenantId, userId: req.auth!.sub, role: t.role }, async (tx) =>
          rowsOf<{
            id: number;
            action: string;
            actorType: string;
            actorId: string | null;
            entityType: string | null;
            entityId: string | null;
            at: string;
            meta: Record<string, unknown>;
          }>(
            await tx.execute(sql`select id::int as id, action, actor_type as "actorType", actor_id as "actorId",
                                        entity_type as "entityType", entity_id as "entityId",
                                        to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as at, meta
                                   from audit.audit_log
                                  where tenant_id = ${t.tenantId} ${before ? sql`and id < ${before}` : sql``}
                                  order by id desc limit ${limit}`),
          ),
        );
        return { items, nextBefore: items.length === limit ? items.at(-1)!.id : null };
      },
    );
  };
}
