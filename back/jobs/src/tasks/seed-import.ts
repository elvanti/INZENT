// data/ 시드 import(TASK-052 후반, D-017): 저장소 data/의 청구 템플릿·보험사 마스터·양식 배치를 ref 테이블에 반영한다.
// 검증은 shared validateSeedFiles(형식·경로·유일성·교차 참조) — 문제가 하나라도 있으면 아무것도 쓰지 않는다.
// 실행 역할: 마이그레이션과 같은 소유자 연결(D-029, ref 쓰기는 앱 역할에 없다). 한 트랜잭션, 다시 돌려도 같은 결과(멱등).
// 게시본 보호: 이미 published/retired인 템플릿·양식의 내용이 data/와 다르면 실패한다(DB 트리거도 막음) — 새 버전 파일을 추가해야 한다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { legalBodyText, validateSeedFiles, type SeedFile } from '@inzent/shared';
import type { Sql } from '../sql.js';

export interface SeedImportReport {
  templates: { inserted: number; updated: number; unchanged: number };
  insurers: number;
  insurerLines: number;
  layouts: { inserted: number; updated: number; unchanged: number };
  /** 원본 양식 등록부(claim-forms/documents.json → ref.form_document·태그). 파일이 없으면 0 */
  formDocuments: { documents: number; tags: number };
  legal: { inserted: number; unchanged: number };
  /** --publish-drafts(비운영 전용, R52): draft 파일을 게시본으로 넣은 수. 옵션을 쓰지 않으면 없다 */
  publishedDrafts?: { templates: number; layouts: number };
  /** --overwrite-published: 덮어쓴 게시본 목록. 옵션을 쓰지 않으면 없다 */
  overwritten?: { templates: string[]; layouts: string[] };
}

export interface SeedImportOptions {
  /**
   * 비운영(스테이징·개발) 전용: data/ 의 draft 템플릿·양식을 published 로 넣는다(R52). 게시본이 0개면 청구를 만들 수 없어서다.
   * 허용은 CLI 가 정한다(BZ_ENV 가 development·staging·test 로 명시됐을 때만, 그 밖·미설정은 exit 2). 이 옵션으로 넣은 DB 는 이후 import 에도 같은 옵션을 써야 한다
   * (옵션 없이 돌리면 게시본을 draft 로 되돌리려다 게시본 보호에 막힌다).
   */
  publishDrafts?: boolean;
  /**
   * 비운영 전용: 내용이 다른 published 템플릿·양식을 저장소 내용으로 덮어쓴다(상태·id 유지, ref.seed_overwrite_* DB 함수, 0038).
   * 이 DB 를 참조하는 기존 claim 도 새 내용을 보게 되므로 스테이징에서만 쓴다. 허용은 CLI 가 정한다(--publish-drafts 와 같은 BZ_ENV 목록).
   */
  overwritePublished?: boolean;
  /**
   * 양식(템플릿·배치·원본 양식 등록부·태그)은 DB 에 없는 것만 넣고 있는 행은 건드리지 않는다(5단계부터 정본은 DB, 내부 작업자 도구가 고친다).
   * 배포 때 쓴다. overwritePublished 와 함께 쓸 수 없다. 보험사·약관류는 영향 없음.
   */
  formsInsertOnly?: boolean;
  /** 실행 환경(BZ_ENV). overwritePublished 는 DB 표식(ref.deployment_env)이 이 값과 같을 때만 진행한다 */
  env?: string;
}

export class SeedImportError extends Error {
  override name = 'SeedImportError';
}

// .old 표식 경로(참조 전용, ARCHITECTURE.md §9: 디렉터리 `x.old/`, 파일 `v1.old.json`)는 시드가 아니다.
export const isOldPath = (path: string) => /(^|\/)[^/]*\.old(\/|\.[^/]*$|$)/.test(path);

export async function importSeed(
  db: Sql,
  all: readonly SeedFile[],
  opts: SeedImportOptions = {},
): Promise<SeedImportReport> {
  const files = all.filter((f) => !isOldPath(f.path));
  const { issues, data } = validateSeedFiles(files);
  if (issues.length)
    throw new SeedImportError(
      `시드 검증 실패 ${issues.length}건: ${issues.map((i) => `${i.path}: ${i.message}`).join(' / ')}`,
    );
  const report: SeedImportReport = {
    templates: { inserted: 0, updated: 0, unchanged: 0 },
    insurers: 0,
    insurerLines: 0,
    layouts: { inserted: 0, updated: 0, unchanged: 0 },
    formDocuments: { documents: 0, tags: 0 },
    legal: { inserted: 0, unchanged: 0 },
  };
  // 검증은 파일 그대로 한 뒤(위), 넣을 상태만 바꾼다. 템플릿·양식을 함께 올리므로 "게시 양식은 게시 템플릿에만" 규칙도 그대로 맞는다
  const publish = <T extends { status: string }>(xs: readonly T[]) =>
    opts.publishDrafts ? xs.map((x) => (x.status === 'draft' ? { ...x, status: 'published' } : x)) : xs;
  const templatesIn = publish(data.templates);
  const layoutsIn = publish(data.layouts);
  if (opts.publishDrafts)
    report.publishedDrafts = {
      templates: data.templates.filter((t) => t.status === 'draft').length,
      layouts: data.layouts.filter((l) => l.status === 'draft').length,
    };
  if (opts.overwritePublished && opts.formsInsertOnly)
    throw new SeedImportError('--overwrite-published 와 --forms-insert-only 는 함께 쓸 수 없다');
  if (opts.overwritePublished) report.overwritten = { templates: [], layouts: [] };
  await db.query('begin');
  try {
    if (opts.overwritePublished) {
      // DB 함수는 표식이 "있는지"만 본다. 표식이 지금 실행 환경과 같은지도 확인한다(다른 환경을 가리키는 DB 에 잘못 붙은 경우 거부)
      const marker = (await db.query<{ env: string }>(`select env from ref.deployment_env`)).rows[0]?.env;
      if (!marker || marker !== opts.env)
        throw new SeedImportError(
          `--overwrite-published 거부: DB 환경 표식(${marker ?? '없음'})이 BZ_ENV(${opts.env ?? '없음'})와 다르다`,
        );
    }
    const templateIds = new Map<string, string>();
    for (const t of templatesIn) {
      const raw = files.find((f) => f.path === `claim-templates/${t.line}/v${t.version}.json`)!.data;
      const cur = (
        await db.query<{ id: string; status: string; schema: unknown }>(
          `select id, status, schema from ref.claim_template where line = $1::app.insurance_line and version = $2`,
          [t.line, t.version],
        )
      ).rows[0];
      if (!cur) {
        const r = await db.query<{ id: string }>(
          `insert into ref.claim_template (line, version, status, schema, published_at) values ($1::app.insurance_line, $2, $3, $4::jsonb,
             case when $3 = 'draft' then null else now() end) returning id`,
          [t.line, t.version, t.status, JSON.stringify(raw)],
        );
        templateIds.set(`${t.line}/${t.version}`, r.rows[0]!.id);
        report.templates.inserted += 1;
        continue;
      }
      templateIds.set(`${t.line}/${t.version}`, cur.id);
      if (opts.formsInsertOnly) {
        report.templates.unchanged += 1;
        continue;
      }
      // 구조 전체를 키 순서 무관하게 비교한다(JSON.stringify 의 키 목록 replacer 는 중첩 객체의 다른 키까지 걸러 내 바뀐 것을 놓쳤다)
      const same = isDeepStrictEqual(cur.schema, raw);
      if (same && cur.status === t.status) {
        report.templates.unchanged += 1;
        continue;
      }
      if (
        cur.status !== 'draft' &&
        !same &&
        opts.overwritePublished &&
        cur.status === 'published' &&
        t.status === 'published'
      ) {
        await db.query(`select ref.seed_overwrite_template($1, $2::jsonb)`, [cur.id, JSON.stringify(raw)]);
        report.overwritten!.templates.push(`${t.line}/v${t.version}`);
        report.templates.updated += 1;
        continue;
      }
      if (cur.status !== 'draft' && !same)
        throw new SeedImportError(
          `템플릿 ${t.line}/v${t.version}은 ${cur.status} 상태라 내용을 바꿀 수 없다 — 새 버전 파일을 추가`,
        );
      await db.query(
        `update ref.claim_template set schema = $2::jsonb, status = $3, published_at = case when $3 = 'draft' then null else coalesce(published_at, now()) end
          where id = $1`,
        [cur.id, JSON.stringify(raw), t.status],
      );
      report.templates.updated += 1;
    }

    for (const ins of data.insurers) {
      await db.query(
        `insert into ref.insurer (id, code, name, short_name, logo_key, active) values ($1, $2, $3, $4, $5, $6)
         on conflict (id) do update set code = excluded.code, name = excluded.name, short_name = excluded.short_name,
           logo_key = excluded.logo_key, active = excluded.active`,
        [ins.id, ins.code, ins.name, ins.shortName, ins.logoKey, ins.active],
      );
      report.insurers += 1;
      for (const l of ins.lines) {
        await db.query(
          `insert into ref.insurer_line (insurer_id, line, claim_fax_number, is_virtual_fax, fax_unsupported_since, supports_group_insurance,
             claim_limit_note, source_url, verified_at, claim_fax_mode, call_center_phone)
           values ($1, $2::app.insurance_line, $3, $4, $5::date, $6, $7, $8, $9::date, $10, $11)
           on conflict (insurer_id, line) do update set claim_fax_number = excluded.claim_fax_number, is_virtual_fax = excluded.is_virtual_fax,
             fax_unsupported_since = excluded.fax_unsupported_since, supports_group_insurance = excluded.supports_group_insurance,
             claim_limit_note = excluded.claim_limit_note, source_url = excluded.source_url, verified_at = excluded.verified_at,
             claim_fax_mode = excluded.claim_fax_mode, call_center_phone = excluded.call_center_phone`,
          [
            ins.id,
            l.line,
            l.claimFaxNumber,
            l.isVirtualFax,
            l.faxUnsupportedSince,
            l.supportsGroupInsurance,
            l.claimLimitNote,
            l.sourceUrl,
            l.verifiedAt,
            l.claimFaxMode,
            ins.callCenterPhone,
          ],
        );
        report.insurerLines += 1;
      }
    }

    // 원본 양식 등록부(0043): 배치가 등록부를 참조하므로 배치보다 먼저. 파일에 있는 것만 맞추고(제목·보험사·용량·태그 집합),
    // 파일에 없는 DB 행은 그대로 둔다(내부 작업자 도구가 넣은 것일 수 있다)
    if (data.formDocuments) {
      const tagIds = new Map<string, number>();
      for (const t of data.formDocuments.tags) {
        const r = await db.query<{ id: number }>(
          opts.formsInsertOnly
            ? `with ins as (insert into ref.form_tag (grp, key, label) values ($1, $2, $3) on conflict (grp, key) do nothing returning id)
               select id from ins union all select id from ref.form_tag where grp = $1 and key = $2`
            : `insert into ref.form_tag (grp, key, label) values ($1, $2, $3)
               on conflict (grp, key) do update set label = excluded.label returning id`,
          [t.group, t.key, t.label],
        );
        tagIds.set(`${t.group}:${t.key}`, r.rows[0]!.id);
        report.formDocuments.tags += 1;
      }
      for (const d of data.formDocuments.documents) {
        const sha = Buffer.from(d.sha256, 'hex');
        const insurerId = d.insurer === null ? null : data.insurers.find((i) => i.code === d.insurer)!.id;
        if (
          opts.formsInsertOnly &&
          (await db.query(`select 1 from ref.form_document where sha256 = $1`, [sha])).rows.length > 0
        )
          continue;
        await db.query(
          `insert into ref.form_document (sha256, title, insurer_id, byte_size) values ($1, $2, $3, $4)
           on conflict (sha256) do update set title = excluded.title, insurer_id = excluded.insurer_id, byte_size = excluded.byte_size`,
          [sha, d.title, insurerId, d.bytes],
        );
        const ids = d.tags.map((t) => tagIds.get(t)!);
        await db.query(`delete from ref.form_document_tag where sha256 = $1 and not (tag_id = any($2::smallint[]))`, [
          sha,
          ids,
        ]);
        for (const id of ids)
          await db.query(`insert into ref.form_document_tag (sha256, tag_id) values ($1, $2) on conflict do nothing`, [
            sha,
            id,
          ]);
        report.formDocuments.documents += 1;
      }
    }

    for (const l of layoutsIn) {
      const templateId = templateIds.get(`${l.templateLine}/${l.templateVersion}`)!;
      const insurerId = l.insurer === null ? null : data.insurers.find((i) => i.code === l.insurer)!.id;
      const cur = (
        await db.query<{
          id: string;
          status: string;
          field_map: unknown;
          pdf_key: string | null;
          pdf_sha: Uint8Array | null;
        }>(
          `select id, status, field_map, base_pdf_key as pdf_key, base_pdf_sha256 as pdf_sha from ref.claim_form_layout
            where template_id = $1 and insurer_id is not distinct from $2 and version = $3`,
          [templateId, insurerId, l.version],
        )
      ).rows[0];
      if (cur && opts.formsInsertOnly) {
        report.layouts.unchanged += 1;
        continue;
      }
      const pdfSha = l.basePdf ? Buffer.from(l.basePdf.sha256, 'hex') : null;
      if (!cur && opts.formsInsertOnly) {
        // insert-only 는 DB 템플릿을 그대로 쓰는데 배치는 저장소 템플릿 파일로만 검사했다. 넣기 직전에 둘이 같은지 본다.
        // 넣을 배치의 템플릿만, 커밋까지 다른 편집이 끼지 않게 잠근다(템플릿을 전부 잠그면 게시와 교착할 수 있다)
        const tpl = (
          await db.query<{ schema: unknown }>(`select schema from ref.claim_template where id = $1 for share`, [
            templateId,
          ])
        ).rows[0]!;
        const raw = files.find((f) => f.path === `claim-templates/${l.templateLine}/v${l.templateVersion}.json`)!.data;
        // 상태는 --publish-drafts 로 파일과 달라질 수 있어 비교에서 뺀다
        const body = (x: unknown) => ({ ...(x as object), status: undefined });
        if (!isDeepStrictEqual(body(tpl.schema), body(raw)))
          throw new SeedImportError(
            `양식 ${l.templateLine}/${l.insurer ?? '_generic'}/v${l.version}: DB 의 템플릿 ${l.templateLine}/v${l.templateVersion}이 저장소 파일과 다르다 — 저장소의 이 배치 파일을 빼고 내부 도구에서 만들거나, 저장소 템플릿 파일을 DB 와 맞춘다`,
          );
      }
      if (!cur) {
        await db.query(
          `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
           values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
          [templateId, insurerId, l.version, l.basePdf?.key ?? null, pdfSha, JSON.stringify(l.fieldMap), l.status],
        );
        report.layouts.inserted += 1;
        continue;
      }
      // jsonb 는 객체 키 순서를 바꿔 저장하므로 문자열 비교는 늘 "다름"이 된다(배열 순서는 그대로 비교)
      const samePdf =
        (cur.pdf_key ?? null) === (l.basePdf?.key ?? null) &&
        (cur.pdf_sha === null ? pdfSha === null : pdfSha !== null && Buffer.from(cur.pdf_sha).equals(pdfSha));
      const same = isDeepStrictEqual(cur.field_map, l.fieldMap) && samePdf;
      if (same && cur.status === l.status) {
        report.layouts.unchanged += 1;
        continue;
      }
      if (
        cur.status !== 'draft' &&
        !same &&
        opts.overwritePublished &&
        cur.status === 'published' &&
        l.status === 'published'
      ) {
        // 덮어쓰기 함수(0038)는 배치(field_map)만 바꾼다 — 원본 PDF 가 바뀐 게시본은 새 버전으로
        if (!samePdf)
          throw new SeedImportError(
            `양식 ${l.templateLine}/${l.insurer ?? '_generic'}/v${l.version}의 원본 PDF 가 바뀌었다 — 덮어쓰기는 배치만 바꾼다, 새 버전 파일을 추가`,
          );
        await db.query(`select ref.seed_overwrite_layout($1, $2::jsonb)`, [cur.id, JSON.stringify(l.fieldMap)]);
        report.overwritten!.layouts.push(`${l.templateLine}/${l.insurer ?? '_generic'}/v${l.version}`);
        report.layouts.updated += 1;
        continue;
      }
      if (cur.status !== 'draft' && !same)
        throw new SeedImportError(
          `양식 ${l.templateLine}/${l.insurer ?? '_generic'}/v${l.version}은 ${cur.status} 상태라 내용을 바꿀 수 없다`,
        );
      await db.query(
        `update ref.claim_form_layout set field_map = $2::jsonb, status = $3, base_pdf_key = $4, base_pdf_sha256 = $5 where id = $1`,
        [cur.id, JSON.stringify(l.fieldMap), l.status, l.basePdf?.key ?? null, pdfSha],
      );
      report.layouts.updated += 1;
    }
    // 약관류 문서(FN-070, 0027): 한 번 넣은 버전은 바꿀 수 없다(DB 트리거도 막음) — 개정은 새 버전 파일.
    for (const d of data.legal) {
      const body = legalBodyText(d);
      const sha = createHash('sha256').update(body, 'utf8').digest();
      const cur = (
        await db.query<{ body_sha256: Uint8Array; effective_at: string; requires_reconsent: boolean }>(
          `select body_sha256, effective_at::text, requires_reconsent from ref.consent_document where consent_type = $1 and version = $2`,
          [d.consentType, d.version],
        )
      ).rows[0];
      if (!cur) {
        await db.query(
          `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at)
           values ($1, $2, $3, $4, $5, $6, $7::timestamptz)`,
          [
            d.consentType,
            d.version,
            sha,
            `seed:legal/${d.consentType}/${d.version}`,
            body,
            d.requiresReconsent,
            d.effectiveAt,
          ],
        );
        report.legal.inserted += 1;
        continue;
      }
      const same =
        Buffer.from(cur.body_sha256).equals(sha) &&
        new Date(cur.effective_at).getTime() === new Date(d.effectiveAt).getTime() &&
        cur.requires_reconsent === d.requiresReconsent;
      if (!same)
        throw new SeedImportError(
          `약관 문서 ${d.consentType}/${d.version}은 이미 있어 내용을 바꿀 수 없다 — 새 버전 파일을 추가`,
        );
      report.legal.unchanged += 1;
    }
    await db.query('commit');
    return report;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}

/** seed:import --dir: dir 아래 *.json 을 dir 기준 상대 경로(`/` 구분)로 읽는다. .old 표식 경로는 importSeed 가 거른다. */
export function readSeedDir(dir: string): SeedFile[] {
  const walk = (d: string): string[] =>
    readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  // .old 경로는 읽기 전에 뺀다(참조 전용 파일의 JSON 이 깨져 있어도 시드 가져오기를 막지 않게)
  return walk(dir)
    .map((p) => ({ p, path: relative(dir, p).split(sep).join('/') }))
    .filter(({ p, path }) => p.endsWith('.json') && !isOldPath(path))
    .map(({ p, path }) => ({ path, data: JSON.parse(readFileSync(p, 'utf8')) as unknown }));
}
