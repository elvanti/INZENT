// 보험사 참조 목록(F07 청구 대상 선택). 비민감 공용 참조(ref.insurer·insurer_line)를 업권별로 준다 — 팩스번호 자체는 내보내지 않고 있음/없음만.
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { rowsOf } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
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

    // 보험사 원본 양식 배치(청구 대상의 formLayoutId). 공용 기준 데이터(ref) — 청구서 PDF 를 만드는 기기가 원본 위에 값을 얹는다
    const layoutOf = async (req: Parameters<typeof permit>[0], id: string) => {
      const t = req.tenant!;
      return deps.db.tenant(
        { tenantId: t.tenantId, userId: req.auth!.sub, role: t.role },
        async (tx) =>
          rowsOf<{ id: string; fieldMap: unknown[]; sha: string | null }>(
            await tx.execute(sql`select id::text, field_map as "fieldMap", encode(base_pdf_sha256, 'hex') as sha
                                 from ref.claim_form_layout l where l.id = ${id} and (
          l.status='published' or (l.status='retired' and exists (
            select 1 from app.claim_target ct join app.claim c on c.id=ct.claim_id
            where ct.form_layout_id=l.id and c.template_id=l.template_id and c.deleted_at is null
          ))
        )`),
          )[0],
      );
    };
    app.get(
      '/claim-form-layouts/:id',
      {
        preHandler: [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)],
        schema: {
          operationId: 'getClaimFormLayout',
          tags: ['reference'],
          params: z.object({ id: z.uuid() }),
          response: {
            200: z.object({
              id: z.uuid(),
              /** 배치 항목(shared SeedClaimFormLayoutSchema.fieldMap 형식) */
              fieldMap: z.array(z.record(z.string(), z.unknown())),
              /** 원본 PDF 를 이 서버에서 받을 수 있는지(없으면 자체 서식) */
              basePdfAvailable: z.boolean(),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const l = await layoutOf(req, req.params.id);
        if (!l) throw new HttpError(404, 'not_found', '양식을 찾을 수 없습니다.');
        const basePdfAvailable = l.sha && deps.formPdf ? await deps.formPdf.has(l.sha) : false;
        return { id: l.id, fieldMap: l.fieldMap as Record<string, unknown>[], basePdfAvailable };
      },
    );
    app.get(
      '/claim-form-layouts/:id/pdf',
      {
        preHandler: [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)],
        schema: {
          operationId: 'getClaimFormLayoutPdf',
          tags: ['reference'],
          params: z.object({ id: z.uuid() }),
          response: { 200: z.any() },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.read', now());
        const l = await layoutOf(req, req.params.id);
        const pdf = l?.sha && deps.formPdf ? await deps.formPdf.get(l.sha) : null;
        if (!pdf) throw new HttpError(404, 'form_pdf_unavailable', '이 양식의 원본 PDF 가 서버에 없습니다.');
        return reply.type('application/pdf').header('cache-control', 'private, max-age=86400').send(Buffer.from(pdf));
      },
    );
  };
}
