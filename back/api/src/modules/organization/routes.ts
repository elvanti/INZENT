// HTTP만: 스키마 · 문지기(액세스 토큰·조직·권한) · service 호출.
// 권한 이름(shared rbac)으로 먼저 막아 의미 있는 403을 주고, 범위(팀장은 자기 팀)·순환·대표 유지는 DB 함수·정책이 최종 판정한다.
// 가입(조직 만들기·참여)은 비밀번호를 다루는 auth 모듈이 이 모듈의 service 를 부른다(index.ts).
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { enforce, ipOf, RateLimiter, RATE_RULES } from '../../rate-limit.js';
import {
  ApproveIn,
  BulkOut,
  ChartOut,
  JoinCode,
  JoinCodeOut,
  JoinMembersOut,
  JoinMembersQuery,
  JoinPreviewOut,
  JoinRequestIn,
  LeaderIn,
  MyJoinRequestsOut,
  OfficeIn,
  OrgOut,
  OrgPatchIn,
  PendingOut,
  PlacementIn,
  RejectIn,
  StatsOut,
  StatsQuery,
  TeamIn,
  TeamOut,
  TeamPatchIn,
} from './schemas.js';
import { OrganizationService } from './service.js';

const tags = ['organization'];

export function organizationRoutes(deps: AuthDeps, svc = new OrganizationService(deps.db)): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const limiter = new RateLimiter(now);
  const rules = { ...RATE_RULES, ...deps.rateRules };
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const UserIdParam = z.object({ userId: z.uuid() });
  const TeamIdParam = z.object({ teamId: z.uuid() });

  return async (app) => {
    const authed = [requireAccess(deps.jwtSecret, now, deps.db)];
    const inTenant = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    // ───────── 로그인 전: 코드 미리보기·상위자 후보 ─────────
    app.get(
      '/join/:code',
      {
        schema: {
          operationId: 'previewJoinCode',
          tags,
          params: z.object({ code: JoinCode }),
          response: { 200: JoinPreviewOut },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `join-preview:ip:${ipOf(req)}`, rule: rules.joinPreviewPerIp }]);
        return svc.preview(req.params.code);
      },
    );
    app.get(
      '/join/:code/members',
      {
        schema: {
          operationId: 'listJoinParentCandidates',
          tags,
          params: z.object({ code: JoinCode }),
          querystring: JoinMembersQuery,
          response: { 200: JoinMembersOut },
        },
      },
      async (req, reply) => {
        enforce(limiter, reply, [{ key: `join-preview:ip:${ipOf(req)}`, rule: rules.joinPreviewPerIp }]);
        return svc.joinMembers(req.params.code, req.query.teamId ?? null);
      },
    );

    // ───────── 로그인 후(조직 선택 전): 내 참여 신청 ─────────
    app.get(
      '/me/join-requests',
      { preHandler: authed, schema: { operationId: 'listMyJoinRequests', tags, response: { 200: MyJoinRequestsOut } } },
      async (req) => svc.myJoinRequests(req.auth!.sub),
    );
    app.post(
      '/me/join-requests',
      {
        preHandler: authed,
        schema: {
          operationId: 'requestJoin',
          tags,
          body: JoinRequestIn,
          response: { 201: z.object({ tenantId: z.uuid() }) },
        },
      },
      async (req, reply) => {
        const b = req.body;
        const out = await svc.requestJoin(req, req.auth!.sub, b.code, b.teamId ?? null, b.parentUserId ?? null);
        return reply.status(201).send(out);
      },
    );

    // ───────── 조직 ─────────
    app.get(
      '/org',
      { preHandler: inTenant, schema: { operationId: 'getOrganization', tags, response: { 200: OrgOut } } },
      async (req) => svc.org(ctxOf(req)),
    );
    app.patch(
      '/org',
      {
        preHandler: inTenant,
        schema: { operationId: 'updateOrganization', tags, body: OrgPatchIn, response: { 200: OrgOut } },
      },
      async (req) => {
        permit(req, 'tenant.settings', now());
        return svc.updateOrg(ctxOf(req), req.body);
      },
    );
    app.post(
      '/org/join-code/rotate',
      { preHandler: inTenant, schema: { operationId: 'rotateJoinCode', tags, response: { 200: JoinCodeOut } } },
      async (req) => {
        permit(req, 'join_code.rotate', now());
        return svc.rotateJoinCode(req, ctxOf(req));
      },
    );
    app.get(
      '/org/chart',
      { preHandler: inTenant, schema: { operationId: 'getOrgChart', tags, response: { 200: ChartOut } } },
      async (req) => svc.chart(ctxOf(req)) as Promise<z.infer<typeof ChartOut>>,
    );

    // ───────── 참여 승인 ─────────
    app.get(
      '/org/join-requests',
      { preHandler: inTenant, schema: { operationId: 'listJoinRequests', tags, response: { 200: PendingOut } } },
      async (req) => {
        permit(req, 'member.approve', now());
        return svc.pending(ctxOf(req));
      },
    );
    app.post(
      '/org/join-requests/approve',
      {
        preHandler: inTenant,
        schema: { operationId: 'approveJoinRequests', tags, body: ApproveIn, response: { 200: BulkOut } },
      },
      async (req) => {
        permit(req, 'member.approve', now());
        return svc.approve(req, ctxOf(req), req.body.items);
      },
    );
    app.post(
      '/org/join-requests/reject',
      {
        preHandler: inTenant,
        schema: { operationId: 'rejectJoinRequests', tags, body: RejectIn, response: { 200: BulkOut } },
      },
      async (req) => {
        permit(req, 'member.approve', now());
        return svc.reject(req, ctxOf(req), req.body.userIds);
      },
    );

    // ───────── 구성원 배치·직책 ─────────
    app.put(
      '/org/members/:userId/placement',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'placeMember',
          tags,
          params: UserIdParam,
          body: PlacementIn,
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'member.place', now());
        await svc.place(req, ctxOf(req), req.params.userId, req.body.teamId, req.body.parentUserId);
        return reply.status(204).send(null);
      },
    );
    // 대표·관리자 임명·해임 = 예전 소유권 이전 권한(대표만, 최근 MFA)
    app.put(
      '/org/members/:userId/office',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'setMemberOffice',
          tags,
          params: UserIdParam,
          body: OfficeIn,
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'tenant.transfer_ownership', now());
        await svc.setOffice(req, ctxOf(req), req.params.userId, req.body.office);
        return reply.status(204).send(null);
      },
    );

    // ───────── 팀 ─────────
    app.post(
      '/org/teams',
      { preHandler: inTenant, schema: { operationId: 'createTeam', tags, body: TeamIn, response: { 201: TeamOut } } },
      async (req, reply) => {
        permit(req, 'team.manage', now());
        return reply
          .status(201)
          .send(await svc.createTeam(req, ctxOf(req), req.body.name, req.body.description ?? null));
      },
    );
    app.patch(
      '/org/teams/:teamId',
      {
        preHandler: inTenant,
        schema: { operationId: 'updateTeam', tags, params: TeamIdParam, body: TeamPatchIn, response: { 200: TeamOut } },
      },
      async (req) => {
        permit(req, 'team.update', now());
        return svc.updateTeam(req, ctxOf(req), req.params.teamId, req.body);
      },
    );
    app.delete(
      '/org/teams/:teamId',
      {
        preHandler: inTenant,
        schema: { operationId: 'deleteTeam', tags, params: TeamIdParam, response: { 204: z.null() } },
      },
      async (req, reply) => {
        permit(req, 'team.manage', now());
        await svc.deleteTeam(req, ctxOf(req), req.params.teamId);
        return reply.status(204).send(null);
      },
    );
    app.put(
      '/org/teams/:teamId/leader',
      {
        preHandler: inTenant,
        schema: {
          operationId: 'appointTeamLeader',
          tags,
          params: TeamIdParam,
          body: LeaderIn,
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'team.lead.appoint', now());
        await svc.appointLeader(req, ctxOf(req), req.params.teamId, req.body.userId);
        return reply.status(204).send(null);
      },
    );

    // ───────── 1일 통계(그래프) ─────────
    app.get(
      '/org/stats',
      {
        preHandler: inTenant,
        schema: { operationId: 'getOrgStats', tags, querystring: StatsQuery, response: { 200: StatsOut } },
      },
      async (req) => svc.stats(ctxOf(req), req.query),
    );
  };
}
