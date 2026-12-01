// HTTP만: 스키마 · 문지기(액세스 토큰·조직·권한) · service 호출.
// 결과 기록은 claim.write(담당 planner·배정 assistant — DB 정책 owner_writable이 최종 판정), 현황 조회는 claim.read.
// 전송 시작(claim.send, MFA)은 기존 청구 상태 전이 API가 맡는다 — 여기서는 그 뒤 수기 결과만 기록한다.
// R30 이전 경로: plugins/auth·plugins/tenant(템플릿의 http/는 아직 없다).
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { ClaimDeliveryOut, RecordOutcomeIn, RecordOutcomeOut } from './schemas.js';
import { DeliveryService } from './service.js';

export function deliveryRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const svc = new DeliveryService(deps.db);
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.post(
      '/claim-targets/:targetId/transmissions',
      {
        preHandler: pre,
        schema: {
          operationId: 'recordDeliveryOutcome',
          tags: ['delivery'],
          params: z.object({ targetId: z.uuid() }),
          body: RecordOutcomeIn,
          response: { 200: RecordOutcomeOut, 201: RecordOutcomeOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const { out, created } = await svc.recordOutcome(req, ctxOf(req), req.params.targetId, req.body);
        return reply.status(created ? 201 : 200).send(out);
      },
    );

    app.get(
      '/claims/:claimId/delivery',
      {
        preHandler: pre,
        schema: {
          operationId: 'getClaimDelivery',
          tags: ['delivery'],
          params: z.object({ claimId: z.uuid() }),
          response: { 200: ClaimDeliveryOut },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        return svc.claimDelivery(ctxOf(req), req.params.claimId);
      },
    );
  };
}
