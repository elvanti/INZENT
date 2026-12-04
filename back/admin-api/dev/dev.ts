// 로컬 개발 서버(번들·이미지에 들어가지 않는다): 인메모리 PGlite + data/ 기준 데이터 + 설정 대기 운영자 한 명.
//   pnpm --filter @inzent/admin-api dev
// 원본 PDF 는 로컬 사본(data/claim-forms/_base, 버킷에서 받은 것)을 읽는다. 키는 실행마다 새로 만든다(재시작하면 다시 설정).
// 실제 배포의 기준 데이터는 jobs seed:import 가 넣는다. 여기서는 열람에 필요한 행만 그대로 옮긴다.
import { createHash, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { formPdfDir } from '@inzent/server-core';
import { buildApp } from '../src/app.js';
import { createDb } from '../src/db.js';

const DATA = fileURLToPath(new URL('../../../data/', import.meta.url));
const ORIGIN = process.env.BZ_ADMIN_ALLOWED_ORIGIN ?? 'http://127.0.0.1:5174';
const json = <T>(p: string) => JSON.parse(readFileSync(p, 'utf8')) as T;
const versions = (dir: string) => readdirSync(dir).filter((f) => /^v\d+\.json$/.test(f));
const dirs = (dir: string) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.endsWith('.old'))
    .map((d) => d.name);

const pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
await migrate(pg, loadMigrations(MIGRATIONS_DIR));

const insurerId = new Map<string, number>();
for (const f of readdirSync(join(DATA, 'insurers')).filter((x) => x.endsWith('.json'))) {
  const i = json<{ id: number; code: string; name: string; shortName: string }>(join(DATA, 'insurers', f));
  await pg.query(`insert into ref.insurer (id, code, name, short_name) values ($1, $2, $3, $4)`, [
    i.id,
    i.code,
    i.name,
    i.shortName,
  ]);
  insurerId.set(i.code, i.id);
}
const reg = json<{
  tags: { group: string; key: string; label: string }[];
  documents: { sha256: string; title: string; insurer: string | null; bytes: number; tags: string[] }[];
}>(join(DATA, 'claim-forms', 'documents.json'));
for (const t of reg.tags)
  await pg.query(`insert into ref.form_tag (grp, key, label) values ($1, $2, $3)`, [t.group, t.key, t.label]);
for (const d of reg.documents) {
  await pg.query(
    `insert into ref.form_document (sha256, title, insurer_id, byte_size) values (decode($1, 'hex'), $2, $3, $4)`,
    [d.sha256, d.title, d.insurer ? insurerId.get(d.insurer) : null, d.bytes],
  );
  for (const t of d.tags)
    await pg.query(
      `insert into ref.form_document_tag select decode($1, 'hex'), id from ref.form_tag where grp || ':' || key = $2`,
      [d.sha256, t],
    );
}
const templateId = new Map<string, string>();
for (const line of dirs(join(DATA, 'claim-templates')))
  for (const f of versions(join(DATA, 'claim-templates', line))) {
    const t = json<{ line: string; version: number; status: string }>(join(DATA, 'claim-templates', line, f));
    const r = await pg.query<{ id: string }>(
      `insert into ref.claim_template (line, version, status, schema, published_at)
       values ($1::app.insurance_line, $2, $3, $4::jsonb, case when $3 = 'draft' then null else now() end) returning id`,
      [t.line, t.version, t.status, JSON.stringify(t)],
    );
    templateId.set(`${t.line}/${t.version}`, r.rows[0]!.id);
  }
let layouts = 0;
for (const line of dirs(join(DATA, 'claim-forms')))
  for (const ins of dirs(join(DATA, 'claim-forms', line)))
    for (const f of versions(join(DATA, 'claim-forms', line, ins))) {
      const l = json<{
        templateLine: string;
        templateVersion: number;
        insurer: string | null;
        version: number;
        status: string;
        basePdf?: { key: string; sha256: string };
        fieldMap: unknown[];
      }>(join(DATA, 'claim-forms', line, ins, f));
      const tpl = templateId.get(`${l.templateLine}/${l.templateVersion}`);
      if (!tpl) continue;
      await pg.query(
        `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
         values ($1, $2, $3, $4, decode($5, 'hex'), $6::jsonb, $7)`,
        [
          tpl,
          l.insurer ? insurerId.get(l.insurer) : null,
          l.version,
          l.basePdf?.key ?? null,
          l.basePdf?.sha256 ?? null,
          JSON.stringify(l.fieldMap),
          l.status,
        ],
      );
      layouts += 1;
    }

const setupToken = randomBytes(24).toString('base64url');
await pg.query(
  `insert into app.operator_account (email, name, setup_token_hash, setup_expires_at) values ('dev@example.com', '개발 운영자', $1, now() + interval '1 day')`,
  [createHash('sha256').update(setupToken).digest()],
);

const app = await buildApp({
  db: createDb(pg, { lowerRole: 'bz_operator' }),
  jwtSecret: randomBytes(32),
  totpKey: randomBytes(32),
  allowedOrigin: ORIGIN,
  formPdf: formPdfDir(join(DATA, 'claim-forms', '_base')),
  logger: false,
});
const port = Number(process.env.PORT ?? 8081);
await app.listen({ port, host: '127.0.0.1' });
console.log(`admin-api(dev) http://127.0.0.1:${port}  허용 출처 ${ORIGIN}`);
console.log(
  `기준 데이터: 보험사 ${insurerId.size} · 원본 양식 ${reg.documents.length} · 템플릿 ${templateId.size} · 배치 ${layouts}`,
);
console.log(`설정 링크: ${ORIGIN}/#/setup?token=${setupToken}`);
