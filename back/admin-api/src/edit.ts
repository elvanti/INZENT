// 양식 편집(5단계): 원본 PDF 올리기·등록부·태그, 청구 템플릿·양식 배치 초안 → 게시. 정본은 DB(+ 양식 버킷)다.
// 규칙(docs/form-editor-plan.md 6-1):
//  · 초안만 고치고 지운다. 게시본·폐기본은 DB 트리거(freeze_published)가 막고, 운영자는 초안으로만 넣는다(0045).
//  · 템플릿 새 버전 초안을 만들면 원본 템플릿의 보험사별 최신 게시 배치를 새 템플릿 밑 배치 초안으로 복사한다(배치는 템플릿 id 에 묶여 있다).
//  · 템플릿 게시 = 템플릿 + 그 밑 배치 초안 전부 게시 + 같은 라인의 이전 게시 템플릿 폐기(한 트랜잭션, 하나라도 검증에 걸리면 전부 안 함).
//  · 배치 게시 = 같은 (템플릿, 보험사)의 이전 게시 배치 폐기. 게시는 인증 코드를 한 번 더 받는다.
// 잠금 순서: 템플릿 → 배치(사용자 API 의 청구 → 자식 행과 겹치지 않는다).
import { createHash } from 'node:crypto';
import {
  layoutIssues,
  parseTemplate,
  SeedClaimFormLayoutSchema,
  TemplateSchema,
  type ClaimTemplate,
  type SeedClaimFormLayout,
} from '@bozone/shared';
import type { FormPdfStore } from '@bozone/server-core';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Sql } from './db.js';

export interface EditContext {
  formPdf: FormPdfStore;
  /** 요청 하나 = 트랜잭션 하나, 인증된 운영자와 함께 */
  write: <T>(req: FastifyRequest, fn: (q: Sql, op: { id: string }) => Promise<T>) => Promise<T>;
  event: (q: Sql, req: FastifyRequest, operatorId: string, action: string, detail?: object) => Promise<unknown>;
  /** 게시 전 인증 코드 확인(맞지 않으면 던진다) */
  confirmCode: (q: Sql, req: FastifyRequest, operatorId: string, code: string) => Promise<void>;
  error: (status: number, code: string, message: string, issues?: string[]) => Error;
}

export const PDF_MAX_BYTES = 20 * 1024 * 1024;
const JSON_MAX_BYTES = 2 * 1024 * 1024;
const SHA = z.string().regex(/^[0-9a-f]{64}$/);
const TAG = z.string().regex(/^[a-z][a-z0-9_]*:[a-z0-9][a-z0-9_]*$/);
const Code = z.string().regex(/^\d{6}$/, '인증 코드 6자리');
const Title = z.string().trim().min(1).max(200);
const InsurerId = z.number().int().min(1).max(32767).nullable();
const FieldMap = SeedClaimFormLayoutSchema.shape.fieldMap;
const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

export function registerEditRoutes(app: FastifyInstance, ctx: EditContext) {
  const { write, event, error } = ctx;
  const notFound = (what: string) => error(404, 'not_found', `${what}이(가) 없습니다.`);
  const notDraft = () => error(409, 'not_draft', '초안만 고칠 수 있습니다. 새 버전 초안을 만드세요.');

  app.addContentTypeParser('application/pdf', { parseAs: 'buffer', bodyLimit: PDF_MAX_BYTES }, (_req, body, done) =>
    done(null, body),
  );

  // ── 원본 양식(PDF)·등록부·태그 ──

  app.post('/v1/documents', { bodyLimit: PDF_MAX_BYTES }, async (req) => {
    const meta = z
      .object({ title: Title, insurerId: z.coerce.number().int().min(1).max(32767).optional() })
      .parse(req.query);
    if (!Buffer.isBuffer(req.body)) throw error(415, 'unsupported', 'PDF 파일(application/pdf)만 올릴 수 있습니다.');
    const pdf = new Uint8Array(req.body);
    // 시그니처: 파일 첫 1KB 안에 %PDF- (앞에 쓰레기 바이트가 붙은 PDF 도 리더는 연다)
    if (!Buffer.from(pdf.subarray(0, 1024)).includes('%PDF-')) throw error(400, 'not_pdf', 'PDF 파일이 아닙니다.');
    const sha = createHash('sha256').update(pdf).digest('hex');
    return write(req, async (q, op) => {
      const dup = await q.query<{ title: string }>(`select title from ref.form_document where sha256 = $1`, [
        Buffer.from(sha, 'hex'),
      ]);
      if (dup.rows[0]) throw error(409, 'exists', `이미 등록된 파일입니다: ${dup.rows[0].title}`);
      // 버킷에 먼저 둔다(내용 주소라 다시 올려도 같다). DB 쓰기가 실패하면 등록되지 않은 객체만 남는다
      await ctx.formPdf.put(sha, pdf);
      await q.query(`insert into ref.form_document (sha256, title, insurer_id, byte_size) values ($1, $2, $3, $4)`, [
        Buffer.from(sha, 'hex'),
        meta.title,
        meta.insurerId ?? null,
        pdf.byteLength,
      ]);
      await event(q, req, op.id, 'document.upload', { sha256: sha, bytes: pdf.byteLength });
      return { sha256: sha };
    });
  });

  app.post('/v1/documents/:sha', async (req) => {
    const { sha } = z.object({ sha: SHA }).parse(req.params);
    const body = z
      .object({ title: Title.optional(), insurerId: InsurerId.optional(), tags: z.array(TAG).max(50).optional() })
      .strict()
      .parse(req.body);
    return write(req, async (q, op) => {
      const key = Buffer.from(sha, 'hex');
      const cur = await q.query(`select 1 from ref.form_document where sha256 = $1 for no key update`, [key]);
      if (!cur.rows[0]) throw notFound('원본 양식');
      if (body.title !== undefined || body.insurerId !== undefined)
        await q.query(
          `update ref.form_document set title = coalesce($2, title),
                  insurer_id = case when $4 then $3 else insurer_id end where sha256 = $1`,
          [key, body.title ?? null, body.insurerId ?? null, body.insurerId !== undefined],
        );
      if (body.tags) {
        const want = [...new Set(body.tags)];
        const ids = await q.query<{ id: number }>(
          `select id from ref.form_tag where grp || ':' || key = any($1::text[])`,
          [want],
        );
        if (ids.rows.length !== want.length) throw error(400, 'unknown_tag', '없는 태그가 있습니다.');
        await q.query(`delete from ref.form_document_tag where sha256 = $1`, [key]);
        for (const { id } of ids.rows)
          await q.query(`insert into ref.form_document_tag (sha256, tag_id) values ($1, $2)`, [key, id]);
      }
      await event(q, req, op.id, 'document.edit', { sha256: sha, ...body });
      return { ok: true };
    });
  });

  app.post('/v1/tags', async (req) => {
    const body = z
      .object({
        group: z.string().regex(/^[a-z][a-z0-9_]*$/, '묶음: 영문 소문자·숫자·_'),
        key: z.string().regex(/^[a-z0-9][a-z0-9_]*$/, '키: 영문 소문자·숫자·_'),
        label: Title,
      })
      .strict()
      .parse(req.body);
    return write(req, async (q, op) => {
      const r = await q.query<{ id: number }>(
        `insert into ref.form_tag (grp, key, label) values ($1, $2, $3) on conflict (grp, key) do nothing returning id`,
        [body.group, body.key, body.label],
      );
      if (!r.rows[0]) throw error(409, 'exists', `이미 있는 태그입니다: ${body.group}:${body.key}`);
      await event(q, req, op.id, 'tag.create', body);
      return { id: r.rows[0].id };
    });
  });

  // ── 템플릿 ──

  interface TemplateRow {
    id: string;
    line: string;
    version: number;
    status: string;
    schema: unknown;
  }
  const templateFor = async (q: Sql, id: string, lock = false) => {
    const r = await q.query<TemplateRow>(
      `select id, line::text, version, status, schema from ref.claim_template where id = $1 ${lock ? 'for no key update' : ''}`,
      [id],
    );
    if (!r.rows[0]) throw notFound('템플릿');
    return r.rows[0];
  };
  /** 저장된 스키마의 업권·버전·상태는 행 값으로 맞춘다(편집기가 보낸 값은 믿지 않는다) */
  const withRow = (schema: unknown, t: Pick<TemplateRow, 'line' | 'version'>, status: string) => ({
    ...(schema as object),
    line: t.line,
    version: t.version,
    status,
  });

  app.post('/v1/templates', async (req) => {
    const { fromId } = z.object({ fromId: z.uuid() }).strict().parse(req.body);
    return write(req, async (q, op) => {
      const src = await templateFor(q, fromId);
      // 같은 라인의 버전 번호를 차례로 받는다(동시에 두 초안을 만들지 않게 라인 단위로 잠근다)
      await q.query(`select pg_advisory_xact_lock(hashtext('claim_template:' || $1))`, [src.line]);
      const open = await q.query(
        `select 1 from ref.claim_template where line = $1::app.insurance_line and status = 'draft'`,
        [src.line],
      );
      if (open.rows[0]) throw error(409, 'draft_exists', '이 업권에 아직 게시하지 않은 템플릿 초안이 있습니다.');
      const v = await q.query<{ v: number }>(
        `select coalesce(max(version), 0) + 1 as v from ref.claim_template where line = $1::app.insurance_line`,
        [src.line],
      );
      const version = v.rows[0]!.v;
      const ins = await q.query<{ id: string }>(
        `insert into ref.claim_template (line, version, status, schema) values ($1::app.insurance_line, $2, 'draft', $3::jsonb)
         returning id`,
        [src.line, version, JSON.stringify(withRow(src.schema, { line: src.line, version }, 'draft'))],
      );
      const id = ins.rows[0]!.id;
      // 원본 템플릿의 보험사별 최신 게시 배치를 새 템플릿 밑 배치 초안(v1)으로
      const copied = await q.query(
        `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
         select $1, l.insurer_id, 1, l.base_pdf_key, l.base_pdf_sha256, l.field_map, 'draft'
           from (select distinct on (insurer_id) * from ref.claim_form_layout
                  where template_id = $2 and status = 'published' order by insurer_id, version desc) l
         returning id`,
        [id, src.id],
      );
      await event(q, req, op.id, 'template.draft', { id, from: src.id, layouts: copied.rows.length });
      return { id, version, layouts: copied.rows.length };
    });
  });

  app.post('/v1/templates/:id', { bodyLimit: JSON_MAX_BYTES }, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { schema } = z.object({ schema: z.unknown() }).strict().parse(req.body);
    return write(req, async (q, op) => {
      const t = await templateFor(q, id, true);
      if (t.status !== 'draft') throw notDraft();
      const next = withRow(schema, t, 'draft');
      // 형식이 맞아야 저장한다(DB jsonb 에 엉뚱한 모양이 들어가지 않게). 의미 검사 결과는 돌려주고 게시 때 막는다
      const shape = TemplateSchema.safeParse(next);
      if (!shape.success)
        throw error(
          400,
          'invalid',
          '템플릿 형식이 맞지 않습니다.',
          shape.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
        );
      await q.query(`update ref.claim_template set schema = $2::jsonb where id = $1`, [id, JSON.stringify(next)]);
      await event(q, req, op.id, 'template.edit', { id });
      return { issues: await templateIssues(q, id, next) };
    });
  });

  /** 템플릿 의미 검사 + 그 밑 배치 초안이 이 템플릿과 맞는지 */
  const templateIssues = async (q: Sql, id: string, schema: unknown): Promise<string[]> => {
    const p = parseTemplate(schema);
    if (!p.ok) return p.issues;
    const ls = await q.query<{ insurer: string | null; version: number; field_map: unknown }>(
      `select coalesce(i.code, '_generic') as insurer, l.version, l.field_map from ref.claim_form_layout l
         left join ref.insurer i on i.id = l.insurer_id where l.template_id = $1 and l.status = 'draft'
        order by 1`,
      [id],
    );
    return ls.rows.flatMap((l) =>
      checkLayout(l.field_map, p.template).map((m) => `배치 ${l.insurer} v${l.version}: ${m}`),
    );
  };

  app.post('/v1/templates/:id/publish', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { code } = z.object({ code: Code }).strict().parse(req.body);
    return write(req, async (q, op) => {
      const t = await templateFor(q, id, true);
      if (t.status !== 'draft') throw notDraft();
      await q.query(`select pg_advisory_xact_lock(hashtext('claim_template:' || $1))`, [t.line]);
      // 옛 초안을 게시하면 더 새 게시본이 폐기된다
      const newer = await q.query(
        `select 1 from ref.claim_template where line = $1::app.insurance_line and status = 'published' and version > $2`,
        [t.line, t.version],
      );
      if (newer.rows[0])
        throw error(409, 'stale_draft', '이 초안보다 새 버전이 이미 게시되어 있습니다. 초안을 지우세요.');
      const issues = await templateIssues(q, id, t.schema);
      if (issues.length) throw error(400, 'invalid', '게시할 수 없습니다. 문제를 고친 뒤 다시 시도하세요.', issues);
      await ctx.confirmCode(q, req, op.id, code);
      await q.query(`update ref.claim_template set status = 'published', schema = $2::jsonb where id = $1`, [
        id,
        JSON.stringify(withRow(t.schema, t, 'published')),
      ]);
      const pub = await q.query(
        `update ref.claim_form_layout set status = 'published' where template_id = $1 and status = 'draft' returning id`,
        [id],
      );
      const retired = await q.query(
        `update ref.claim_template set status = 'retired'
          where line = $1::app.insurance_line and status = 'published' and id <> $2 returning id`,
        [t.line, id],
      );
      await event(q, req, op.id, 'template.publish', {
        id,
        line: t.line,
        version: t.version,
        layouts: pub.rows.length,
        retired: retired.rows.length,
      });
      return { ok: true, layouts: pub.rows.length };
    });
  });

  app.delete('/v1/templates/:id', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return write(req, async (q, op) => {
      const t = await templateFor(q, id, true);
      if (t.status !== 'draft') throw notDraft();
      await q.query(`delete from ref.claim_form_layout where template_id = $1`, [id]);
      await q.query(`delete from ref.claim_template where id = $1`, [id]);
      await event(q, req, op.id, 'template.delete', { id, line: t.line, version: t.version });
      return { ok: true };
    });
  });

  // ── 배치 ──

  interface LayoutRow {
    id: string;
    template_id: string;
    insurer_id: number | null;
    version: number;
    status: string;
    field_map: unknown;
  }
  const layoutFor = async (q: Sql, id: string) => {
    const r = await q.query<LayoutRow>(
      `select id, template_id, insurer_id, version, status, field_map from ref.claim_form_layout where id = $1 for no key update`,
      [id],
    );
    if (!r.rows[0]) throw notFound('배치');
    return r.rows[0];
  };
  const pdfLabel = async (q: Sql, sha: string | null) => {
    if (sha === null) return null;
    const r = await q.query<{ title: string }>(`select title from ref.form_document where sha256 = $1`, [
      Buffer.from(sha, 'hex'),
    ]);
    if (!r.rows[0]) throw error(400, 'unknown_pdf', '등록되지 않은 원본 양식입니다.');
    return r.rows[0].title;
  };
  /** 배치 검사: 저장된 형식 + 템플릿과의 교차 검사 */
  const checkLayout = (fieldMap: unknown, tpl: ClaimTemplate<string>): string[] => {
    const f = FieldMap.safeParse(fieldMap);
    if (!f.success) return f.error.issues.map((i) => `fieldMap.${i.path.join('.')}: ${i.message}`);
    return layoutIssues(f.data, tpl);
  };
  const layoutCheck = async (q: Sql, templateId: string, fieldMap: unknown) => {
    const t = await templateFor(q, templateId);
    const p = parseTemplate(t.schema);
    return p.ok ? checkLayout(fieldMap, p.template) : p.issues.map((m) => `템플릿: ${m}`);
  };

  app.post('/v1/layouts', async (req) => {
    const body = z
      .object({
        templateId: z.uuid(),
        insurerId: InsurerId,
        /** 이 배치의 칸·원본 PDF 를 복사해 시작한다 */
        fromId: z.uuid().optional(),
        basePdfSha256: SHA.nullable().optional(),
      })
      .strict()
      .parse(req.body);
    return write(req, async (q, op) => {
      const t = await templateFor(q, body.templateId, true);
      if (t.status === 'retired') throw error(409, 'retired', '폐기된 템플릿에는 배치를 만들 수 없습니다.');
      const open = await q.query(
        `select 1 from ref.claim_form_layout where template_id = $1 and insurer_id is not distinct from $2 and status = 'draft'`,
        [t.id, body.insurerId],
      );
      if (open.rows[0]) throw error(409, 'draft_exists', '이 보험사에 아직 게시하지 않은 배치 초안이 있습니다.');
      let fieldMap: unknown = [];
      let sha = body.basePdfSha256 ?? null;
      if (body.fromId) {
        const src = await q.query<{ field_map: unknown; sha: Uint8Array | null }>(
          `select field_map, base_pdf_sha256 as sha from ref.claim_form_layout where id = $1`,
          [body.fromId],
        );
        if (!src.rows[0]) throw notFound('복사할 배치');
        fieldMap = src.rows[0].field_map;
        if (body.basePdfSha256 === undefined) sha = src.rows[0].sha ? hex(src.rows[0].sha) : null;
      }
      const v = await q.query<{ v: number }>(
        `select coalesce(max(version), 0) + 1 as v from ref.claim_form_layout where template_id = $1 and insurer_id is not distinct from $2`,
        [t.id, body.insurerId],
      );
      const ins = await q.query<{ id: string }>(
        `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
         values ($1, $2, $3, $4, $5, $6::jsonb, 'draft') returning id`,
        [
          t.id,
          body.insurerId,
          v.rows[0]!.v,
          await pdfLabel(q, sha),
          sha && Buffer.from(sha, 'hex'),
          JSON.stringify(fieldMap),
        ],
      );
      const id = ins.rows[0]!.id;
      await event(q, req, op.id, 'layout.draft', {
        id,
        templateId: t.id,
        insurerId: body.insurerId,
        from: body.fromId,
      });
      return { id, version: v.rows[0]!.v };
    });
  });

  app.post('/v1/layouts/:id', { bodyLimit: JSON_MAX_BYTES }, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const body = z.object({ fieldMap: z.unknown(), basePdfSha256: SHA.nullable().optional() }).strict().parse(req.body);
    return write(req, async (q, op) => {
      const l = await layoutFor(q, id);
      if (l.status !== 'draft') throw notDraft();
      const f = FieldMap.safeParse(body.fieldMap);
      if (!f.success)
        throw error(
          400,
          'invalid',
          '배치 형식이 맞지 않습니다.',
          f.error.issues.map((i) => `fieldMap.${i.path.join('.')}: ${i.message}`),
        );
      if (body.basePdfSha256 !== undefined)
        await q.query(`update ref.claim_form_layout set base_pdf_key = $2, base_pdf_sha256 = $3 where id = $1`, [
          id,
          await pdfLabel(q, body.basePdfSha256),
          body.basePdfSha256 && Buffer.from(body.basePdfSha256, 'hex'),
        ]);
      await q.query(`update ref.claim_form_layout set field_map = $2::jsonb where id = $1`, [
        id,
        JSON.stringify(f.data satisfies SeedClaimFormLayout['fieldMap']),
      ]);
      await event(q, req, op.id, 'layout.edit', { id, items: f.data.length });
      return { issues: await layoutCheck(q, l.template_id, f.data) };
    });
  });

  app.post('/v1/layouts/:id/publish', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { code } = z.object({ code: Code }).strict().parse(req.body);
    return write(req, async (q, op) => {
      // 잠금 순서: 템플릿 → 배치
      const pre = await q.query<{ template_id: string }>(
        `select template_id from ref.claim_form_layout where id = $1`,
        [id],
      );
      if (!pre.rows[0]) throw notFound('배치');
      const t = await templateFor(q, pre.rows[0].template_id, true);
      const l = await layoutFor(q, id);
      if (l.status !== 'draft') throw notDraft();
      if (t.status !== 'published')
        throw error(409, 'template_not_published', '템플릿 초안 밑의 배치는 템플릿을 게시할 때 함께 게시됩니다.');
      const newer = await q.query(
        `select 1 from ref.claim_form_layout
          where template_id = $1 and insurer_id is not distinct from $2 and status = 'published' and version > $3`,
        [t.id, l.insurer_id, l.version],
      );
      if (newer.rows[0])
        throw error(409, 'stale_draft', '이 초안보다 새 버전이 이미 게시되어 있습니다. 초안을 지우세요.');
      const issues = await layoutCheck(q, t.id, l.field_map);
      if (issues.length) throw error(400, 'invalid', '게시할 수 없습니다. 문제를 고친 뒤 다시 시도하세요.', issues);
      await ctx.confirmCode(q, req, op.id, code);
      await q.query(`update ref.claim_form_layout set status = 'published' where id = $1`, [id]);
      const retired = await q.query(
        `update ref.claim_form_layout set status = 'retired'
          where template_id = $1 and insurer_id is not distinct from $2 and status = 'published' and id <> $3 returning id`,
        [t.id, l.insurer_id, id],
      );
      await event(q, req, op.id, 'layout.publish', { id, version: l.version, retired: retired.rows.length });
      return { ok: true };
    });
  });

  app.delete('/v1/layouts/:id', async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return write(req, async (q, op) => {
      const l = await layoutFor(q, id);
      if (l.status !== 'draft') throw notDraft();
      await q.query(`delete from ref.claim_form_layout where id = $1`, [id]);
      await event(q, req, op.id, 'layout.delete', { id, version: l.version });
      return { ok: true };
    });
  });
}
