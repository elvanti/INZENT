// 청구 첨부(F11, TASK-065)·대면 서명(F10, TASK-064). 이미지·PDF는 브라우저가 암호화해 /v1/files로 올린 파일을 연결만 한다.
// DB가 강제(0007): 첨부는 draft에서만·파일 = 청구 소유자 것·살아 있는 첨부 합계 50장·순서 유일, 서명은 draft·awaiting_signature에서만·
// 이미지 = 청구 소유자 파일·불변(무효화 표시만)·역할당 살아 있는 서명 1개. 비대면 서명은 링크 검증 경로(TASK-075) 전용.
// 서명 뒤 draft에서 첨부가 바뀌면(추가·삭제·순서 등) DB(0024)가 서명을 무효화하고 열린 서명 링크를 회수한다(D-054).
import { createHash } from 'node:crypto';
import { CLAIM_ATTACHMENT_IMAGE_MODES, CLAIM_ATTACHMENT_KINDS, PARTY_ROLES, inPersonSignPreview } from '@yuzu/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { B64 } from '../../keys.js';
import { rowsOf, type Tx, pgCause } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { claimSigners } from '../claim-parties';
import { insertInPersonSignature } from '../sensitive';

function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pgCause(e);
  if (c.code === '23514' && c.message?.includes('50 pages'))
    throw new HttpError(409, 'too_many_pages', '첨부는 합계 50장까지입니다.');
  if (c.code === 'P0001' && c.message?.includes('only draft'))
    throw new HttpError(409, 'claim_locked', '작성 중(draft)일 때만 첨부를 바꿀 수 있습니다.');
  if (c.code === 'P0001' && c.message?.includes('cannot sign'))
    throw new HttpError(409, 'claim_locked', '서명을 받을 수 있는 상태가 아닙니다.');
  if (c.code === 'P0001' && c.message?.includes('not a live file'))
    throw new HttpError(400, 'bad_file', '이 청구 담당자의 파일이 아닙니다.');
  // 23505 는 제약 이름으로 나눈다(멱등성 리뷰 I-1: 첨부 경쟁이 '서명이 이미 있음'으로 잘못 나가던 문제)
  if (c.code === '23505' && c.constraint === 'signature_live')
    throw new HttpError(409, 'already_signed', '이 역할의 서명이 이미 있습니다.');
  if (c.code === '23505' && (c.constraint === 'attach_file_once' || c.constraint === 'attach_order'))
    throw new HttpError(409, 'attachment_conflict', '첨부가 동시에 바뀌었습니다. 목록을 다시 불러와 주세요.');
  if (c.code === '23505') throw new HttpError(409, 'conflict', '이미 같은 항목이 있습니다.');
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
  /** 올린 시각(청구 상세의 기록) */
  createdAt: z.string(),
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
                                uploaded_by as "uploadedBy", created_at as "createdAt" from app.claim_attachment
                         where claim_id = ${claimId} and deleted_at is null order by page_order`),
  ).map((a) => ({ ...a, createdAt: new Date(a.createdAt).toISOString() }));
}

/** 지금 청구로 만든 대면 서명 미리보기 글의 SHA-256(hex). 서명 화면이 같은 글을 해시해 보낸다 */
async function inPersonPreviewSha256(tx: Tx, claimId: string): Promise<string> {
  const r = rowsOf<{ claimNo: number; insuredName: string; insurers: string[] }>(
    await tx.execute(sql`select c.claim_no as "claimNo", c.insured_name as "insuredName",
        coalesce((select array_agg(coalesce(i.short_name, t.insurer_id::text) order by t.seq)
          from app.claim_target t left join ref.insurer i on i.id = t.insurer_id where t.claim_id = c.id), '{}') as insurers
      from app.claim c where c.id = ${claimId}`),
  )[0]!;
  const text = inPersonSignPreview({ claimNo: r.claimNo, insuredName: r.insuredName, insurerNames: r.insurers });
  return createHash('sha256').update(text, 'utf8').digest('hex');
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
  // 첨부를 바꾸기 전에 청구 행을 먼저 잠근다(D-054 잠금 순서: 청구 → 첨부. 0024 트리거가 같은 행을 다시 잠가도 같은 트랜잭션이라 대기 없음).
  // FOR NO KEY UPDATE는 RLS UPDATE 정책(owner_writable)을 따르므로 쓸 수 없는 청구는 0행 → 그대로 진행해 기존 응답(403·404·409)을 받는다
  const liveAttachment = async (tx: Tx, claimId: string, id: string) =>
    rowsOf<{ id: string }>(
      await tx.execute(
        sql`select id from app.claim_attachment where id = ${id} and claim_id = ${claimId} and deleted_at is null`,
      ),
    ).length === 1;
  const lockClaim = async (tx: Tx, id: string) =>
    rowsOf<{ draft: boolean }>(
      await tx.execute(sql`select status = 'draft' as draft from app.claim where id = ${id} for no key update`),
    )[0];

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
            /** 이 살아 있는 첨부를 새 파일로 바꾼다(같은 자리, FN-057 재입력) */
            replacesAttachmentId: z.uuid().optional(),
          }),
          response: { 201: List },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const replaces = req.body.replacesAttachmentId;
        // 바꾸기는 재입력 표시를 닫을 수 있으므로 새 파일 본문까지 올렸는지 먼저 확인한다(증권과 같은 규칙, FN-057 검토 M2)
        if (replaces) {
          const key = await run(
            req,
            async (tx) =>
              rowsOf<{ key: string }>(
                await tx.execute(
                  sql`select storage_key as key from app.file_object where id = ${req.body.fileId} and deleted_at is null`,
                ),
              )[0]?.key,
          );
          if (key && !(await deps.objectStore.exists(key)))
            throw new HttpError(409, 'documents_not_uploaded', '아직 올리지 않은 파일입니다.');
        }
        const out = await run(req, async (tx) => {
          if (!(await claimExists(tx, req.params.id)))
            throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          await lockClaim(tx, req.params.id);
          const purpose = rowsOf<{ p: string }>(
            await tx.execute(sql`select purpose::text as p from app.file_object where id = ${req.body.fileId}`),
          )[0]?.p;
          if (purpose !== 'claim_attachment')
            throw new HttpError(400, 'bad_file', '청구 첨부용으로 올린 파일이 아닙니다.');
          // 청구 단위로 직렬화한다(트리거와 같은 잠금 키). 순서 계산(max+1)과 중복 확인을 잠금 뒤에 해야 동시 요청이 경쟁하지 않는다
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`claim_attachment:${req.params.id.toLowerCase()}`}, 0))`, // 트리거 키(claim_id::text)와 같게 소문자(R17-4)
          );
          // 멱등(I-1): 같은 파일이 이미 살아 있는 첨부면 새로 붙이지 않고 현재 목록을 그대로 돌려준다(첫 요청과 같은 응답).
          // 다른 속성(kind·장수·이미지 모드)으로 다시 붙이려는 것은 재전송이 아니므로 409
          const same = rowsOf<{ kind: string; image_mode: string; page_count: number }>(
            await tx.execute(sql`select kind, image_mode, page_count from app.claim_attachment
              where claim_id = ${req.params.id} and file_id = ${req.body.fileId} and deleted_at is null`),
          )[0];
          if (same) {
            if (
              same.kind !== req.body.kind ||
              same.image_mode !== req.body.imageMode ||
              same.page_count !== req.body.pageCount
            )
              throw new HttpError(409, 'already_attached', '이 파일은 이미 다른 설정으로 첨부되어 있습니다.');
            // 바꾸기 재전송이면 바꿀 첨부는 이미 지워져 있다. 아직 살아 있으면 바꾸지 않은 것이므로 성공으로 답하지 않는다(L4)
            if (replaces && (await liveAttachment(tx, req.params.id, replaces)))
              throw new HttpError(409, 'already_attached', '이 파일은 이미 이 청구에 첨부되어 있습니다.');
            // 이 청구에 없던 첨부 id 로 "바꾸기"를 재전송하면 바꾼 적이 없다 — 붙어 있지 않을 때와 같이 404
            if (
              replaces &&
              !rowsOf(
                await tx.execute(
                  sql`select 1 from app.claim_attachment where id = ${replaces} and claim_id = ${req.params.id}`,
                ),
              ).length
            )
              throw new HttpError(404, 'not_found', '첨부를 찾을 수 없습니다.');
            return listOut(await listAttachments(tx, req.params.id));
          }
          // 바꾸기: 이전 첨부를 지우고 그 순서에 넣는다. 잃은 키의 파일이었으면 재입력 표시를 닫는다
          const old = replaces
            ? rowsOf<{ po: number; fid: string }>(
                await tx.execute(sql`update app.claim_attachment set deleted_at = now()
                  where id = ${replaces} and claim_id = ${req.params.id} and deleted_at is null
                  returning page_order as po, file_id::text as fid`),
              )[0]
            : undefined;
          // 보이지만 쓸 수 없으면(RLS UPDATE 0행) 바꾸기 없는 추가와 같이 403(L3)
          if (replaces && !old)
            throw (await liveAttachment(tx, req.params.id, replaces))
              ? new HttpError(403, 'forbidden', '이 청구를 바꿀 권한이 없습니다.')
              : new HttpError(404, 'not_found', '첨부를 찾을 수 없습니다.');
          await tx.execute(sql`insert into app.claim_attachment (tenant_id, claim_id, file_id, kind, page_order, image_mode, page_count, uploaded_by)
            values (${req.tenant!.tenantId}, ${req.params.id}, ${req.body.fileId}, ${req.body.kind}, ${
              old
                ? sql`${old.po}`
                : sql`(select coalesce(max(page_order), 0) + 1 from app.claim_attachment
              where claim_id = ${req.params.id} and deleted_at is null)`
            }, ${req.body.imageMode}, ${req.body.pageCount}, 'planner') returning id`);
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
          // 추가·삭제와 같은 순서로 청구 잠금을 먼저 잡는다(행 잠금 → 트리거 advisory 순서와 엇갈려 교착하지 않게, R17-5)
          const claim = await lockClaim(tx, req.params.id);
          // 보이지만 쓸 수 없는 청구(owner_writable 아님)는 잠금이 0행 — 아래 UPDATE 도 0행이라 바뀐 것 없이 200 이 나갔다
          if (!claim)
            throw (await claimExists(tx, req.params.id))
              ? new HttpError(403, 'forbidden', '이 청구를 바꿀 권한이 없습니다.')
              : new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`claim_attachment:${req.params.id.toLowerCase()}`}, 0))`,
          );
          const cur = await listAttachments(tx, req.params.id);
          const want = req.body.ids;
          if (
            want.length !== cur.length ||
            new Set(want).size !== want.length ||
            !want.every((id) => cur.some((a) => a.id === id))
          )
            throw new HttpError(400, 'bad_order', '살아 있는 첨부 전부를 한 번씩 보내야 합니다.');
          // 같은 순서면 쓰지 않는다: 두 단계 이동(+1000 → 제자리)도 0024가 내용 변경으로 보고 서명을 무효화한다(D-054).
          // draft가 아니거나 쓸 수 없는 청구는 기존 경로로 DB 잠금·권한 응답을 받는다
          if (claim?.draft && want.every((id, i) => cur[i]!.id === id)) return listOut(cur);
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
          // 추가 경로와 같은 키로 먼저 잠근다(R17-5: 삭제 커밋 전 스냅숏을 본 재첨부가 "이미 첨부됨"으로 답한 뒤 첨부가 사라지지 않게)
          await lockClaim(tx, req.params.id);
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`claim_attachment:${req.params.id.toLowerCase()}`}, 0))`,
          );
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
    // strokeEnc(선택): 서명 획 데이터(필압·시간 등 증빙) 봉투 — 서명 이미지와 같은 DEK, 항목 종류 signature_stroke. 서버는 헤더만 검사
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
            strokeEnc: B64.optional(),
          }),
          response: { 201: SignatureOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const b = req.body;
        // 파일 행은 본문 업로드 전에 생긴다. 열 수 없는 이미지를 가리키는 서명이 남지 않게 본문부터 확인한다(첨부 바꾸기와 같은 규칙)
        const key = await run(
          req,
          async (tx) =>
            rowsOf<{ key: string }>(
              await tx.execute(
                sql`select storage_key as key from app.file_object where id = ${b.imageFileId} and deleted_at is null`,
              ),
            )[0]?.key,
        );
        if (key && !(await deps.objectStore.exists(key)))
          throw new HttpError(409, 'documents_not_uploaded', '아직 올리지 않은 파일입니다.');
        const s = await run(req, async (tx) => {
          if (!(await claimExists(tx, req.params.id)))
            throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          const file = rowsOf<{ p: string; dek: string }>(
            await tx.execute(
              sql`select purpose::text as p, data_key_id::text as dek from app.file_object where id = ${b.imageFileId}`,
            ),
          )[0];
          if (file?.p !== 'signature_image')
            throw new HttpError(400, 'bad_file', '서명 이미지로 올린 파일이 아닙니다.');
          if (!(await lockClaim(tx, req.params.id)))
            throw new HttpError(403, 'forbidden', '이 청구에 서명할 권한이 없습니다.');
          // 서명 화면이 보여 준 미리보기(청구번호·피보험자·보험사)가 지금 청구와 같아야 한다. 화면을 연 뒤 대상을 바꾸면 이전 내용에 한 서명이 된다
          if ((await inPersonPreviewSha256(tx, req.params.id)) !== b.previewSha256)
            throw new HttpError(
              409,
              'preview_stale',
              '서명 화면을 연 뒤 청구 내용이 바뀌었습니다. 새로 고친 뒤 다시 서명해 주세요.',
            );
          const { roles, mode, parties } = await claimSigners(tx, req.params.id, new Date(now()).toISOString());
          if (mode !== 'in_person' || !roles.includes(b.partyRole))
            throw new HttpError(409, 'unexpected_signer', '대면 서명이 필요한 당사자를 확인해 주세요.');
          const name = parties.find((p) => p.role === b.partyRole)?.name;
          if (name && name !== b.signerName.trim())
            throw new HttpError(409, 'wrong_signer', '등록된 당사자의 이름과 서명자 이름이 다릅니다.');
          if (
            rowsOf(
              await tx.execute(sql`select 1 from app.signature where claim_id=${req.params.id}
and party_role<>${b.partyRole} and image_file_id=${b.imageFileId} and invalidated_at is null`),
            ).length
          )
            throw new HttpError(409, 'image_reused', '당사자별로 따로 서명을 받아 주세요.');
          return insertInPersonSignature(tx, {
            tenantId: req.tenant!.tenantId,
            claimId: req.params.id,
            partyRole: b.partyRole,
            signerName: b.signerName,
            imageFileId: b.imageFileId,
            imageDataKeyId: file.dek,
            previewSha256: b.previewSha256,
            consentDocumentIds: b.consentDocumentIds,
            strokeEnc: b.strokeEnc,
            ip: req.ip,
            userAgent: (req.headers['user-agent'] ?? '').slice(0, 300) || null,
          });
        });
        return reply.status(201).send({ ...s, signedAt: new Date(s.signedAt).toISOString(), invalidatedAt: null });
      },
    );
  };
}
