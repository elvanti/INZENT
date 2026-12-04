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
import { HttpError } from '../../http-error.js';
import {
  ClaimDeliveryOut,
  FaxSettingIn,
  FaxSettingOut,
  RecordOutcomeIn,
  RecordOutcomeOut,
  SendFaxQuery,
} from './schemas.js';
import { DeliveryService, FAX_PDF_MAX_BYTES } from './service.js';

export function deliveryRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const svc = new DeliveryService(deps.db, deps.faxVendors);
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    // 팩스 전송 본문: 브라우저가 복호화한 PDF 원시 바이트(이 플러그인 안에서만). 서버는 저장하지 않고 업체로 넘긴다(AGENTS §5 예외)
    app.addContentTypeParser(
      'application/pdf',
      { parseAs: 'buffer', bodyLimit: FAX_PDF_MAX_BYTES },
      (_req, body, done) => done(null, body),
    );

    app.post(
      '/claim-targets/:targetId/fax',
      {
        preHandler: pre,
        bodyLimit: FAX_PDF_MAX_BYTES,
        schema: {
          operationId: 'sendClaimFax',
          tags: ['delivery'],
          params: z.object({ targetId: z.uuid() }),
          querystring: SendFaxQuery,
          response: { 200: RecordOutcomeOut, 201: RecordOutcomeOut, 202: RecordOutcomeOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const body = req.body as unknown;
        if (!Buffer.isBuffer(body)) throw new HttpError(415, 'pdf_required', 'application/pdf 본문이 필요합니다.');
        const { out, status } = await svc.sendFax(req, ctxOf(req), req.params.targetId, req.query.requestNo, body);
        return reply.status(status).send(out);
      },
    );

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

    // 조직 팩스(팝빌) 설정: 대표·관리자(tenant.settings). 조직 구성원 모두가 이 키로 보낸다. 비밀 키는 응답에 싣지 않는다
    app.get(
      '/tenant/fax-setting',
      {
        preHandler: pre,
        schema: { operationId: 'getFaxSetting', tags: ['delivery'], response: { 200: FaxSettingOut } },
      },
      async (req, reply) => {
        permit(req, 'tenant.settings', now());
        reply.header('Cache-Control', 'no-store');
        return svc.faxSetting(ctxOf(req));
      },
    );

    app.put(
      '/tenant/fax-setting',
      {
        preHandler: pre,
        schema: {
          operationId: 'saveFaxSetting',
          tags: ['delivery'],
          body: FaxSettingIn,
          response: { 200: FaxSettingOut },
        },
      },
      async (req, reply) => {
        permit(req, 'tenant.settings', now());
        reply.header('Cache-Control', 'no-store');
        return svc.saveFaxSetting(req, ctxOf(req), req.body);
      },
    );

    app.delete(
      '/tenant/fax-setting',
      { preHandler: pre, schema: { operationId: 'deleteFaxSetting', tags: ['delivery'], response: { 204: z.null() } } },
      async (req, reply) => {
        permit(req, 'tenant.settings', now());
        await svc.deleteFaxSetting(req, ctxOf(req));
        return reply.status(204).send(null);
      },
    );
  };
}
