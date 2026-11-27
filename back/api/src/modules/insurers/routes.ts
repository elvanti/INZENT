// 보험사 참조 목록(F07 청구 대상 선택). 비민감 공용 참조(ref.insurer·insurer_line)를 업권별로 준다 — 팩스번호 자체는 내보내지 않고 있음/없음만.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { rowsOf } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

const Line = z.enum(['non_life', 'life', 'pet', 'liability', 'dental', 'mutual', 'other']);

export function insurerRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  return async (app) => {
    app.get(
      '/insurers',
      {
        preHandler: [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)],
        schema: {
          operationId: 'listInsurers',
          tags: ['reference'],
          querystring: z.object({ line: Line }),
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  id: z.number().int(),
                  code: z.string(),
                  name: z.string(),
                  shortName: z.string(),
                  faxAvailable: z.boolean(),
                  supportsGroupInsurance: z.boolean(),
                  claimFaxMode: z.enum(['fixed', 'customer_issued', 'online_only', 'unknown']),
                  callCenterPhone: z.string().nullable(),
                }),
              ),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const t = req.tenant!;
        const items = await deps.db.tenant({ tenantId: t.tenantId, userId: req.auth!.sub, role: t.role }, async (tx) =>
          rowsOf<{
            id: number;
            code: string;
            name: string;
            shortName: string;
            faxAvailable: boolean;
            supportsGroupInsurance: boolean;
            claimFaxMode: 'fixed' | 'customer_issued' | 'online_only' | 'unknown';
            callCenterPhone: string | null;
          }>(
            await tx.execute(sql`select i.id, i.code, i.name, i.short_name as "shortName",
                                        (l.claim_fax_number is not null and l.fax_unsupported_since is null) as "faxAvailable",
                                        l.supports_group_insurance as "supportsGroupInsurance",
                                        l.claim_fax_mode as "claimFaxMode", l.call_center_phone as "callCenterPhone"
                                   from ref.insurer i join ref.insurer_line l on l.insurer_id = i.id and l.line = ${req.query.line}::app.insurance_line
                                  where i.active order by i.short_name`),
          ),
        );
        return { items };
      },
    );
  };
}
