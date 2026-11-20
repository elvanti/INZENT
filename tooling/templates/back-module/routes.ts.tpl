// HTTP만: schemas 연결 · 인가 · service 호출 · DTO 매핑. SQL(sql`…`)과 repo import 금지(A2, service가 있을 때).
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
// TODO(R30 이전 경로): '../../plugins/auth.js', '../../plugins/tenant.js'  /  R30 이후: '../../http/auth.js', '../../http/tenant.js'
import { requireAccess } from '../../http/auth.js';
import { permit, requireTenant } from '../../http/tenant.js';
import type { AppContainer } from '../../container.js';
import { __Name__Out, __Name__Params } from './schemas.js';

export const __camel__Routes =
  (c: AppContainer): FastifyPluginAsyncZod =>
  async (app) => {
    app.get(
      '/v1/__name__/:id',
      {
        preHandler: [requireAccess(c.auth), requireTenant(), permit('__name__:read')],
        schema: { operationId: 'get__Name__', params: __Name__Params, response: { 200: __Name__Out } },
      },
      async (req) => c.__camel__.get({ tenantId: req.tenantId, userId: req.userId }, req.params.id),
    );
  };
