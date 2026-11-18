// 청구 첨부(F11, TASK-065)·대면 서명(F10, TASK-064). 이미지·PDF는 브라우저가 암호화해 /v1/files로 올린 파일을 연결만 한다.
// DB가 강제(0007): 첨부는 draft에서만·파일 = 청구 소유자 것·살아 있는 첨부 합계 50장·순서 유일, 서명은 draft·awaiting_signature에서만·
// 이미지 = 청구 소유자 파일·불변(무효화 표시만)·역할당 살아 있는 서명 1개. 비대면 서명은 링크 검증 경로(TASK-075) 전용.
import { CLAIM_ATTACHMENT_IMAGE_MODES, CLAIM_ATTACHMENT_KINDS, PARTY_ROLES } from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { rowsOf, type Tx } from '../../db.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};
function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pg(e);
  if (c.code === '23514' && c.message?.includes('50 pages'))
    throw new HttpError(409, 'too_many_pages', '첨부는 합계 50장까지입니다.');
  if (c.code === 'P0001' && c.message?.includes('only draft'))
    throw new HttpError(409, 'claim_locked', '작성 중(draft)일 때만 첨부를 바꿀 수 있습니다.');
  if (c.code === 'P0001' && c.message?.includes('cannot sign'))
    throw new HttpError(409, 'claim_locked', '서명을 받을 수 있는 상태가 아닙니다.');
  if (c.code === 'P0001' && c.message?.includes('not a live file'))
    throw new HttpError(400, 'bad_file', '이 청구 담당자의 파일이 아닙니다.');
  if (c.code === '23505') throw new HttpError(409, 'already_signed', '이 역할의 서명이 이미 있습니다.');
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '이 청구를 바꿀 권한이 없습니다.');
  if (c.code === '23503' || c.code === '23514') throw new HttpError(400, 'invalid', '값이 올바르지 않습니다.');
  throw e;
}

const AttachmentOut = z.object({
  id: z.uuid(),
  fileId: z.uuid(),
  kind: z.enum(CLAIM_ATTACHMENT_KINDS),
  pageOrder: z.number().int(),
  imageMode: z.enum(CLAIM_ATTACHMENT_IMAGE_MODES),
  pageCount: z.number().int(),
  uploadedBy: z.string(),
});
const SignatureOut = z.object({
  id: z.uuid(),
  partyRole: z.enum(PARTY_ROLES),
  signerName: z.string(),
  method: z.string(),
  imageFileId: z.uuid(),
  signedAt: z.string(),
  invalidatedAt: z.string().nullable(),
});

async function listAttachments(tx: Tx, claimId: string) {
  return rowsOf<z.infer<typeof AttachmentOut>>(
    await tx.execute(sql`select id, file_id as "fileId", kind, page_order as "pageOrder", image_mode as "imageMode", page_count as "pageCount",
                                uploaded_by as "uploadedBy" from app.claim_attachment where claim_id = ${claimId} and deleted_at is null order by page_order`),
  );
}

export function claimFileRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => deps.db.tenant(ctxOf(req), fn).catch(mapDbError);
  const claimExists = async (tx: Tx, id: string) =>
    rowsOf<{ id: string }>(await tx.execute(sql`select id from app.claim where id = ${id} and deleted_at is null`))
      .length === 1;

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];
    const Id = z.object({ id: z.uuid() });
    const List = z.object({ items: z.array(AttachmentOut), totalPages: z.number().int() });
    const listOut = (items: z.infer<typeof AttachmentOut>[]) => ({
      items,
      totalPages: items.reduce((n, a) => n + a.pageCount, 0),
    });

    app.get(
      '/claims/:id/attachments',
      {
        preHandler: pre,
        schema: { operationId: 'listAttachments', tags: ['claims'], params: Id, response: { 200: List } },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        return run(req, async (tx) => {
          if (!(await claimExists(tx, req.params.id)))
            throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          return listOut(await listAttachments(tx, req.params.id));
        });
      },
    );

    // 끝에 붙인다(순서 = 마지막 + 1). 50장 넘기면 409(DB 합계 검사, 청구 단위 잠금으로 동시 추가도 막힘)
    app.post(
      '/claims/:id/attachments',
      {
        preHandler: pre,
        schema: {
          operationId: 'addAttachment',
          tags: ['claims'],
          params: Id,
          body: z.object({
            fileId: z.uuid(),
            kind: z.enum(CLAIM_ATTACHMENT_KINDS).default('document'),
            imageMode: z.enum(CLAIM_ATTACHMENT_IMAGE_MODES).default('original'),
            pageCount: z.number().int().min(1).max(50).default(1),
          }),
          response: { 201: List },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const out = await run(req, async (tx) => {
          if (!(await claimExists(tx, req.params.id)))
            throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          const purpose = rowsOf<{ p: string }>(
            await tx.execute(sql`select purpose::text as p from app.file_object where id = ${req.body.fileId}`),
          )[0]?.p;
          if (purpose !== 'claim_attachment')
            throw new HttpError(400, 'bad_file', '청구 첨부용으로 올린 파일이 아닙니다.');
          await tx.execute(sql`insert into app.claim_attachment (tenant_id, claim_id, file_id, kind, page_order, image_mode, page_count, uploaded_by)
            values (${req.tenant!.tenantId}, ${req.params.id}, ${req.body.fileId}, ${req.body.kind}, (select coalesce(max(page_order), 0) + 1 from app.claim_attachment
              where claim_id = ${req.params.id} and deleted_at is null), ${req.body.imageMode}, ${req.body.pageCount}, 'planner')`);
          return listOut(await listAttachments(tx, req.params.id));
        });
        return reply.status(201).send(out);
      },
    );

    // 순서 바꾸기: 살아 있는 첨부 id 전부를 새 순서로(빠지거나 남는 id가 있으면 400). 순서 유일 제약을 피해 두 단계로 옮긴다.
    app.put(
      '/claims/:id/attachments/order',
      {
        preHandler: pre,
        schema: {
          operationId: 'reorderAttachments',
          tags: ['claims'],
          params: Id,
          body: z.object({ ids: z.array(z.uuid()).min(1).max(50) }),
          response: { 200: List },
        },
      },
      async (req) => {
        permit(req, 'claim.write', now());
        return run(req, async (tx) => {
          const cur = await listAttachments(tx, req.params.id);
          const want = req.body.ids;
          if (
            want.length !== cur.length ||
            new Set(want).size !== want.length ||
            !want.every((id) => cur.some((a) => a.id === id))
          )
            throw new HttpError(400, 'bad_order', '살아 있는 첨부 전부를 한 번씩 보내야 합니다.');
          await tx.execute(
            sql`update app.claim_attachment set page_order = page_order + 1000 where claim_id = ${req.params.id} and deleted_at is null`,
          );
          for (const [i, id] of want.entries())
            await tx.execute(sql`update app.claim_attachment set page_order = ${i + 1} where id = ${id}`);
          return listOut(await listAttachments(tx, req.params.id));
        });
      },
    );

    app.delete(
      '/claims/:id/attachments/:attachmentId',
      {
        preHandler: pre,
        schema: {
          operationId: 'removeAttachment',
          tags: ['claims'],
          params: z.object({ id: z.uuid(), attachmentId: z.uuid() }),
          response: { 200: List },
        },
      },
      async (req) => {
        permit(req, 'claim.write', now());
        return run(req, async (tx) => {
          const r = rowsOf<{ id: string }>(
            await tx.execute(sql`update app.claim_attachment set deleted_at = now()
                                  where id = ${req.params.attachmentId} and claim_id = ${req.params.id} and deleted_at is null returning id`),
          );
          if (!r[0]) throw new HttpError(404, 'not_found', '첨부를 찾을 수 없습니다.');
          // 빈 자리를 당겨 1..n 유지
          const rest = await listAttachments(tx, req.params.id);
          await tx.execute(
            sql`update app.claim_attachment set page_order = page_order + 1000 where claim_id = ${req.params.id} and deleted_at is null`,
          );
          for (const [i, a] of rest.entries())
            await tx.execute(sql`update app.claim_attachment set page_order = ${i + 1} where id = ${a.id}`);
          return listOut(await listAttachments(tx, req.params.id));
        });
      },
    );

    // ───────── 대면 서명(F10) ─────────
    app.get(
      '/claims/:id/signatures',
      {
        preHandler: pre,
        schema: {
          operationId: 'listSignatures',
          tags: ['claims'],
          params: Id,
          response: { 200: z.object({ items: z.array(SignatureOut) }) },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const items = await run(req, async (tx) =>
          rowsOf<z.infer<typeof SignatureOut>>(
            await tx.execute(sql`select id, party_role::text as "partyRole", signer_name as "signerName", method, image_file_id as "imageFileId",
                                        signed_at::text as "signedAt", invalidated_at::text as "invalidatedAt"
                                   from app.signature where claim_id = ${req.params.id} order by signed_at`),
          ),
        );
        return {
          items: items.map((s) => ({
            ...s,
            signedAt: new Date(s.signedAt).toISOString(),
            invalidatedAt: s.invalidatedAt && new Date(s.invalidatedAt).toISOString(),
          })),
        };
      },
    );

    // 서명 이미지는 signature_image 용도로 올린 암호문 파일. previewSha256 = 서명할 때 보여준(마스킹) 미리보기 문서 해시(증빙)
    app.post(
      '/claims/:id/signatures',
      {
        preHandler: pre,
        schema: {
          operationId: 'addInPersonSignature',
          tags: ['claims'],
          params: Id,
          body: z.object({
            partyRole: z.enum(PARTY_ROLES),
            signerName: z.string().trim().min(1).max(50),
            imageFileId: z.uuid(),
            previewSha256: z.string().regex(/^[0-9a-f]{64}$/),
            consentDocumentIds: z.array(z.uuid()).max(10).default([]),
          }),
          response: { 201: SignatureOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const b = req.body;
        const s = await run(req, async (tx) => {
          if (!(await claimExists(tx, req.params.id)))
            throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          const purpose = rowsOf<{ p: string }>(
            await tx.execute(sql`select purpose::text as p from app.file_object where id = ${b.imageFileId}`),
          )[0]?.p;
          if (purpose !== 'signature_image')
            throw new HttpError(400, 'bad_file', '서명 이미지로 올린 파일이 아닙니다.');
          return rowsOf<z.infer<typeof SignatureOut>>(
            await tx.execute(sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256,
                                   consent_document_ids, ip, user_agent, signed_at)
              values (${req.tenant!.tenantId}, ${req.params.id}, ${b.partyRole}::app.party_role, ${b.signerName}, 'in_person', ${b.imageFileId},
                ${Buffer.from(b.previewSha256, 'hex')}::bytea, ${`{${b.consentDocumentIds.join(',')}}`}::uuid[], ${req.ip}::inet,
                ${(req.headers['user-agent'] ?? '').slice(0, 300) || null}, now())
              returning id, party_role::text as "partyRole", signer_name as "signerName", method, image_file_id as "imageFileId",
                signed_at::text as "signedAt", invalidated_at::text as "invalidatedAt"`),
          )[0]!;
        });
        return reply.status(201).send({ ...s, signedAt: new Date(s.signedAt).toISOString(), invalidatedAt: null });
      },
    );
  };
}
