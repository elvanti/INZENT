// 동의·청구 대리 위임 기록(F06, TASK-044). 판정 규칙은 shared consents(resolveConsentStatus·validateConsentRecord):
// 서명 방식은 서명이, 종이 업로드는 증빙 파일이 있어야 하고, 동의서가 쓰이던 기간 안에서 받은 동의만 유효.
// DB가 강제(0005·0013): 부모 고객 쓰기 권한, 수집자 = 본인, 근거 서명·파일 = 그 고객 담당자의 것, 기록 후에는 철회만.
// [법률 검토 N42] 구버전 동의를 무효로 볼지(requireCurrentVersion)는 결정 전이라 기본(허용 + outdated 표시)으로 둔다.
import {
  CONSENT_METHODS,
  CONSENT_TYPES,
  CUSTOMER_CONSENT_TYPES,
  resolveConsentStatus,
  validateConsentRecord,
  type ConsentDocument,
  type ConsentRecord,
} from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { rowsOf, type Tx } from '../../db.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { resolveConsentEvidenceReentries } from '../sensitive';

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};
function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pg(e);
  if (c.code === 'P0001' && c.message?.includes('consent_record'))
    throw new HttpError(400, 'bad_evidence', '동의 근거(서명·증빙 파일)가 이 고객 담당자의 것이 아닙니다.');
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '이 고객의 동의를 기록할 권한이 없습니다.');
  if (c.code === '23503' || c.code === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

async function documents(tx: Tx): Promise<ConsentDocument[]> {
  return rowsOf<ConsentDocument>(
    await tx.execute(sql`select id, consent_type as "consentType", version, effective_at::text as "effectiveAt", retired_at::text as "retiredAt"
                           from ref.consent_document`),
  ).map((d) => ({
    ...d,
    effectiveAt: new Date(d.effectiveAt).toISOString(),
    retiredAt: d.retiredAt && new Date(d.retiredAt).toISOString(),
  }));
}
async function records(tx: Tx, customerId: string): Promise<ConsentRecord[]> {
  return rowsOf<ConsentRecord>(
    await tx.execute(sql`select id, customer_id as "customerId", consent_document_id as "consentDocumentId", granted, method, signature_id as "signatureId",
                                evidence_file_id as "evidenceFileId", collected_by_user_id as "collectedByUserId", granted_at::text as "grantedAt",
                                expires_at::text as "expiresAt", revoked_at::text as "revokedAt", created_at::text as "createdAt"
                           from app.consent_record where customer_id = ${customerId}`),
  ).map((r) => ({
    ...r,
    grantedAt: new Date(r.grantedAt).toISOString(),
    createdAt: new Date(r.createdAt).toISOString(),
    expiresAt: r.expiresAt && new Date(r.expiresAt).toISOString(),
    revokedAt: r.revokedAt && new Date(r.revokedAt).toISOString(),
  }));
}

const StatusOut = z.object({
  consentType: z.enum(CONSENT_TYPES),
  state: z.enum(['valid', 'revoked', 'expired', 'refused', 'invalid', 'missing']),
  outdated: z.boolean(),
  recordId: z.uuid().nullable(),
  documentVersion: z.string().nullable(),
  issues: z.array(z.object({ code: z.string(), message: z.string() })),
});

export function consentRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => deps.db.tenant(ctxOf(req), fn).catch(mapDbError);

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/consent-documents',
      {
        preHandler: pre,
        schema: {
          operationId: 'listConsentDocuments',
          tags: ['consents'],
          response: {
            200: z.object({
              items: z.array(
                z.object({
                  id: z.uuid(),
                  consentType: z.string(),
                  version: z.string(),
                  effectiveAt: z.string(),
                  requiresReconsent: z.boolean(),
                }),
              ),
            }),
          },
        },
      },
      async (req) => {
        const items = await run(req, async (tx) =>
          rowsOf<{ id: string; consentType: string; version: string; effectiveAt: string; requiresReconsent: boolean }>(
            await tx.execute(sql`select id, consent_type as "consentType", version, effective_at::text as "effectiveAt", requires_reconsent as "requiresReconsent"
                                   from ref.consent_document where effective_at <= now() and (retired_at is null or retired_at > now())
                                  order by consent_type, effective_at desc`),
          ),
        );
        return { items: items.map((d) => ({ ...d, effectiveAt: new Date(d.effectiveAt).toISOString() })) };
      },
    );

    // 고객용 동의 5종의 현재 상태(청구 전 점검과 같은 판정)
    app.get(
      '/customers/:id/consents',
      {
        preHandler: pre,
        schema: {
          operationId: 'customerConsents',
          tags: ['consents'],
          params: z.object({ id: z.uuid() }),
          response: { 200: z.object({ ready: z.boolean(), statuses: z.array(StatusOut) }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const { docs, recs, exists } = await run(req, async (tx) => ({
          exists:
            rowsOf(await tx.execute(sql`select 1 from app.customer where id = ${req.params.id} and deleted_at is null`))
              .length === 1,
          docs: await documents(tx),
          recs: await records(tx, req.params.id),
        }));
        if (!exists) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
        const at = new Date(now()).toISOString();
        const statuses = CUSTOMER_CONSENT_TYPES.map((type) => {
          const s = resolveConsentStatus(req.params.id, type, recs, docs, at);
          return {
            consentType: type,
            state: s.state,
            outdated: s.outdated,
            recordId: s.record?.id ?? null,
            documentVersion: s.document?.version ?? null,
            issues: s.issues,
          };
        });
        return { ready: statuses.every((s) => s.state === 'valid'), statuses };
      },
    );

    app.post(
      '/customers/:id/consents',
      {
        preHandler: pre,
        schema: {
          operationId: 'recordConsent',
          tags: ['consents'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            consentDocumentId: z.uuid(),
            granted: z.boolean(),
            method: z.enum(CONSENT_METHODS),
            signatureId: z.uuid().optional(),
            evidenceFileId: z.uuid().optional(),
            expiresAt: z.iso.datetime({ offset: true }).optional(),
          }),
          response: { 201: z.object({ id: z.uuid() }) },
        },
      },
      async (req, reply) => {
        permit(req, 'consent.record', now());
        const b = req.body;
        const at = new Date(now()).toISOString();
        // 증빙은 본문까지 올린 파일만(증권과 같은 규칙, FN-057 검토 M2). 보이지 않는 파일은 DB 트리거가 bad_evidence로 거절한다
        if (b.evidenceFileId) {
          const key = await run(
            req,
            async (tx) =>
              rowsOf<{ key: string }>(
                await tx.execute(
                  sql`select storage_key as key from app.file_object where id = ${b.evidenceFileId} and deleted_at is null`,
                ),
              )[0]?.key,
          );
          if (key && !(await deps.objectStore.exists(key)))
            throw new HttpError(409, 'documents_not_uploaded', '아직 올리지 않은 파일입니다.');
        }
        const id = await run(req, async (tx) => {
          const draft: ConsentRecord = {
            id: '00000000-0000-4000-8000-000000000000',
            customerId: req.params.id,
            consentDocumentId: b.consentDocumentId,
            granted: b.granted,
            method: b.method,
            signatureId: b.signatureId ?? null,
            evidenceFileId: b.evidenceFileId ?? null,
            collectedByUserId: req.auth!.sub,
            grantedAt: at,
            expiresAt: b.expiresAt ?? null,
            createdAt: at,
          };
          const issues = validateConsentRecord(draft, await documents(tx));
          if (issues.length) throw new HttpError(400, 'invalid_consent', issues.map((i) => i.message).join(' / '));
          const rid = rowsOf<{ id: string }>(
            await tx.execute(sql`insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, signature_id, evidence_file_id,
                                   collected_by_user_id, granted_at, expires_at)
              values (${req.tenant!.tenantId}, ${req.params.id}, ${b.consentDocumentId}, ${b.granted}, ${b.method}, ${b.signatureId ?? null},
                ${b.evidenceFileId ?? null}, ${req.auth!.sub}, ${at}::timestamptz, ${b.expiresAt ?? null}::timestamptz) returning id`),
          )[0]!.id;
          // 잃은 키의 증빙으로 받은 동의를 새 증빙으로 다시 받았으면 재입력 표시를 닫는다(FN-057)
          if (b.evidenceFileId) await resolveConsentEvidenceReentries(tx, req, rid, b.evidenceFileId);
          return rid;
        });
        return reply.status(201).send({ id });
      },
    );

    app.post(
      '/consents/:id/revoke',
      {
        preHandler: pre,
        schema: {
          operationId: 'revokeConsent',
          tags: ['consents'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'consent.record', now());
        const n = await run(
          req,
          async (tx) =>
            rowsOf(
              await tx.execute(sql`update app.consent_record set revoked_at = ${new Date(now()).toISOString()}::timestamptz
                                       where id = ${req.params.id} and revoked_at is null returning id`),
            ).length,
        );
        if (n !== 1) throw new HttpError(404, 'not_found', '동의 기록을 찾을 수 없습니다.');
        return reply.status(204).send(null);
      },
    );
  };
}
