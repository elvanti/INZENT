import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import {
  formPdfStore,
  FsObjectStore,
  LocalKeyProvider,
  newTotpSecret,
  signHs256,
  totpAt,
  totpStep,
} from '@bozone/server-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { createDb } from '../src/db';

// 5단계 양식 편집: 원본 PDF 올리기·등록부·태그, 템플릿·배치 초안 → 게시
vi.setConfig({ testTimeout: 60_000 });
const OP = '00000000-0000-4000-8000-0000000000a1';
const T1 = '00000000-0000-4000-8000-0000000000c1';
const L1 = '00000000-0000-4000-8000-0000000000d1';
const SHA = 'ab'.repeat(32);
const JWT = randomBytes(32);
const TOTP_KEY = randomBytes(32);
const SECRET = newTotpSecret();
const bucket = mkdtempSync(join(tmpdir(), 'admin-edit-'));
const nonLife = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8'),
) as Record<string, unknown>;
const checkItem = (value: string) => ({ source: 'field.accident_detail_mode', kind: 'check', page: 1, x: 1, y: 1, value });

let pg: PGlite;
let app: FastifyInstance;
let clock = Date.UTC(2026, 11, 3, 0, 0, 0);
let token = '';

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  const enc = await new LocalKeyProvider(TOTP_KEY).encrypt('totp_secret', SECRET);
  await pg.query(
    `insert into app.operator_account (id, email, name, status, password_hash, totp_secret_enc)
       values ($1, 'op@example.com', '운영자', 'active', 'x', $2)`,
    [OP, Buffer.from(enc)],
  );
  await pg.exec(
    `insert into ref.insurer (id, code, name, short_name) values (9001, 'ganada', '가나다손해보험', '가나다');
     insert into ref.form_tag (grp, key, label) values ('doc', 'claim_form', '청구서');
     insert into ref.form_document (sha256, title) values ('\\x${SHA}', '가나다 청구서')`,
  );
  await pg.query(
    `insert into ref.claim_template (id, line, version, status, schema, published_at) values ($1, 'non_life', 1, 'published', $2, now())`,
    [T1, JSON.stringify({ ...nonLife, status: 'published', version: 1 })],
  );
  await pg.query(
    `insert into ref.claim_form_layout (id, template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
       values ($1, $2, 9001, 1, '가나다 청구서', '\\x${SHA}', $3, 'published')`,
    [L1, T1, JSON.stringify([checkItem('attached')])],
  );
  app = await buildApp({
    db: createDb(pg, { lowerRole: 'bz_operator' }),
    jwtSecret: JWT,
    totpKey: TOTP_KEY,
    allowedOrigin: 'https://internal.example.com',
    now: () => clock,
    formPdf: formPdfStore(new FsObjectStore(bucket)),
  });
  const t = Math.floor(clock / 1000);
  token = signHs256(JWT, { use: 'op_access', sub: OP, iat: t, exp: t + 1800 });
}, 120_000);
afterAll(async () => {
  await app?.close();
  await pg?.close();
  rmSync(bucket, { recursive: true, force: true });
});

const auth = () => ({ authorization: `Bearer ${token}` });
const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload, headers: auth() });
const del = (url: string) => app.inject({ method: 'DELETE', url, headers: auth() });
const get = (url: string) => app.inject({ method: 'GET', url, headers: auth() });
/** 다음 30초 칸의 코드(같은 코드 재사용은 거부되므로 매번 시계를 민다) */
const code = () => {
  clock += 30_000;
  return totpAt(SECRET, totpStep(clock));
};
const status = async (table: string, id: string) =>
  (await pg.query<{ s: string }>(`select status s from ref.${table} where id = $1`, [id])).rows[0]?.s;
const events = async () =>
  (await pg.query<{ a: string }>(`select action a from app.operator_event order by id`)).rows.map((r) => r.a);

describe('원본 양식 올리기·등록부·태그', () => {
  const file = new TextEncoder().encode('%PDF-1.7 새 양식');
  const sha = createHash('sha256').update(file).digest('hex');
  const upload = (body: Uint8Array, title = '새 양식') =>
    app.inject({
      method: 'POST',
      url: `/v1/documents?title=${encodeURIComponent(title)}&insurerId=9001`,
      payload: Buffer.from(body),
      headers: { ...auth(), 'content-type': 'application/pdf' },
    });

  it('PDF 를 올리면 버킷(pdf/<sha256>)과 등록부에 들어간다. PDF 가 아니거나 이미 있으면 거절', async () => {
    expect((await upload(new TextEncoder().encode('hello'))).json().error).toBe('not_pdf');
    const r = await upload(file);
    expect(r.json()).toEqual({ sha256: sha });
    expect(readFileSync(join(bucket, 'pdf', sha))).toEqual(Buffer.from(file));
    expect((await upload(file, '다른 이름')).json().error).toBe('exists');
    const docs = (await get('/v1/documents')).json().documents as { sha256: string; insurerId: number; bytes: number }[];
    expect(docs.find((d) => d.sha256 === sha)).toMatchObject({ insurerId: 9001, bytes: file.byteLength });
    // 로그인 없이는 못 올린다
    const anon = await app.inject({ method: 'POST', url: '/v1/documents?title=x', payload: Buffer.from(file), headers: { 'content-type': 'application/pdf' } });
    expect(anon.statusCode).toBe(401);
  });

  it('제목·보험사·태그를 고치고, 새 태그를 만든다', async () => {
    expect((await post(`/v1/documents/${sha}`, { tags: ['doc:nope'] })).json().error).toBe('unknown_tag');
    expect((await post('/v1/tags', { group: 'doc', key: 'proxy', label: '위임장' })).statusCode).toBe(200);
    expect((await post('/v1/tags', { group: 'doc', key: 'proxy', label: '위임장' })).json().error).toBe('exists');
    expect((await post(`/v1/documents/${sha}`, { title: '가나다 위임장', insurerId: null, tags: ['doc:proxy'] })).statusCode).toBe(200);
    const d = ((await get('/v1/documents?tag=doc:proxy')).json().documents as object[])[0];
    expect(d).toMatchObject({ sha256: sha, title: '가나다 위임장', insurerId: null, tags: ['doc:proxy'] });
  });
});

describe('배치 새 버전', () => {
  let l2 = '';
  it('게시본을 복사해 초안을 만들고, 같은 보험사에 초안이 또 있으면 거절', async () => {
    const r = await post('/v1/layouts', { templateId: T1, insurerId: 9001, fromId: L1 });
    expect(r.json()).toMatchObject({ version: 2 });
    l2 = r.json().id;
    const d = (await get(`/v1/layouts/${l2}`)).json();
    expect(d).toMatchObject({ status: 'draft', basePdfSha256: SHA, fieldMap: [checkItem('attached')] });
    expect((await post('/v1/layouts', { templateId: T1, insurerId: 9001 })).json().error).toBe('draft_exists');
  });

  it('형식이 틀리면 저장하지 않고, 템플릿과 안 맞는 칸은 저장하되 문제로 돌려주고 게시를 막는다', async () => {
    const bad = await post(`/v1/layouts/${l2}`, { fieldMap: [{ source: 'field.x', kind: 'nope', page: 1, x: 1, y: 1 }] });
    expect(bad.statusCode).toBe(400);
    expect(bad.json().issues.length).toBeGreaterThan(0);
    const saved = await post(`/v1/layouts/${l2}`, { fieldMap: [checkItem('attached'), checkItem('없는값')] });
    expect(saved.json().issues).toEqual([expect.stringContaining('옵션 값 없는값')]);
    const pub = await post(`/v1/layouts/${l2}/publish`, { code: code() });
    expect(pub.json()).toMatchObject({ error: 'invalid', issues: [expect.stringContaining('없는값')] });
  });

  it('게시: 인증 코드가 맞아야 하고, 이전 게시본은 폐기된다. 게시본은 고치거나 지우지 못한다', async () => {
    expect((await post(`/v1/layouts/${l2}`, { fieldMap: [checkItem('attached')] })).json().issues).toEqual([]);
    expect((await post(`/v1/layouts/${l2}/publish`, { code: '000000' })).json().error).toBe('invalid_code');
    const c = code();
    expect((await post(`/v1/layouts/${l2}/publish`, { code: c })).json()).toEqual({ ok: true });
    expect([await status('claim_form_layout', L1), await status('claim_form_layout', l2)]).toEqual(['retired', 'published']);
    expect((await post(`/v1/layouts/${l2}`, { fieldMap: [] })).json().error).toBe('not_draft');
    expect((await del(`/v1/layouts/${l2}`)).json().error).toBe('not_draft');
    // 방금 게시에 쓴 코드로 다시 게시하면 '방금 쓴 코드'
    const l3 = (await post('/v1/layouts', { templateId: T1, insurerId: 9001, fromId: l2 })).json().id;
    expect((await post(`/v1/layouts/${l3}/publish`, { code: c })).json().error).toBe('code_used');
    await del(`/v1/layouts/${l3}`);
  });

  it('초안은 지울 수 있다', async () => {
    const r = await post('/v1/layouts', { templateId: T1, insurerId: null, basePdfSha256: SHA });
    expect((await del(`/v1/layouts/${r.json().id}`)).json()).toEqual({ ok: true });
    expect(await status('claim_form_layout', r.json().id)).toBeUndefined();
    expect((await post('/v1/layouts', { templateId: T1, insurerId: null, basePdfSha256: 'ef'.repeat(32) })).json().error).toBe('unknown_pdf');
  });
});

describe('템플릿 새 버전', () => {
  let t2 = '';
  it('초안을 만들면 보험사별 최신 게시 배치가 새 템플릿 밑 초안으로 복사된다', async () => {
    const r = await post('/v1/templates', { fromId: T1 });
    expect(r.json()).toMatchObject({ version: 2, layouts: 1 });
    t2 = r.json().id;
    const ls = (await get(`/v1/layouts?templateId=${t2}`)).json().layouts;
    expect(ls).toEqual([expect.objectContaining({ status: 'draft', insurerId: 9001, version: 1 })]);
    expect((await post('/v1/templates', { fromId: T1 })).json().error).toBe('draft_exists');
    // 템플릿 초안 밑 배치는 따로 게시하지 않는다
    expect((await post(`/v1/layouts/${ls[0].id}/publish`, { code: code() })).json().error).toBe('template_not_published');
  });

  it('고친 템플릿과 안 맞게 된 배치 초안을 문제로 알리고 게시를 막는다', async () => {
    const schema = (await get(`/v1/templates/${t2}`)).json().schema;
    expect((await post(`/v1/templates/${t2}`, { schema: { ...schema, sections: [] } })).json().error).toBe('invalid');
    // 배치가 찍는 선택지(attached)를 템플릿에서 뺀다
    type F = { key: string; options?: { value: string }[] };
    const noDetail = {
      ...schema,
      fields: schema.fields.map((f: F) =>
        f.key === 'accident_detail_mode' ? { ...f, options: f.options!.filter((o) => o.value !== 'attached') } : f,
      ),
    };
    const r = await post(`/v1/templates/${t2}`, { schema: { ...noDetail, title: '바뀐 제목' } });
    expect(r.json().issues.some((m: string) => m.startsWith('배치 ganada v1'))).toBe(true);
    expect((await post(`/v1/templates/${t2}/publish`, { code: code() })).json().error).toBe('invalid');
    expect((await post(`/v1/templates/${t2}`, { schema: { ...schema, title: '바뀐 제목' } })).json().issues).toEqual([]);
  });

  it('게시: 템플릿·배치 초안이 함께 게시되고 이전 템플릿은 폐기된다', async () => {
    expect((await post(`/v1/templates/${t2}/publish`, { code: code() })).json()).toEqual({ ok: true, layouts: 1 });
    expect([await status('claim_template', T1), await status('claim_template', t2)]).toEqual(['retired', 'published']);
    const ls = (await get(`/v1/layouts?templateId=${t2}`)).json().layouts;
    expect(ls.map((l: { status: string }) => l.status)).toEqual(['published']);
    const t = (await get(`/v1/templates/${t2}`)).json();
    expect(t).toMatchObject({ status: 'published', schema: { title: '바뀐 제목', version: 2, status: 'published' } });
    expect((await del(`/v1/templates/${t2}`)).json().error).toBe('not_draft');
  });

  it('더 새 버전이 게시된 옛 초안은 게시하지 않는다(템플릿·배치)', async () => {
    const old = await pg.query<{ id: string }>(
      `insert into ref.claim_template (line, version, status, schema) values ('non_life', 0, 'draft', $1) returning id`,
      [JSON.stringify({ ...nonLife, status: 'draft', version: 0 })],
    );
    expect((await post(`/v1/templates/${old.rows[0]!.id}/publish`, { code: code() })).json().error).toBe('stale_draft');
    await pg.query(`delete from ref.claim_template where id = $1`, [old.rows[0]!.id]);
    const cur = (await get(`/v1/layouts?templateId=${t2}&insurerId=9001`)).json().layouts[0];
    // 초안 v2 를 만든 뒤 v3 이 (다른 경로로) 게시된 경우
    const oldL = await pg.query<{ id: string }>(
      `insert into ref.claim_form_layout (template_id, insurer_id, version, field_map, status) values ($1, 9001, $2, '[]', 'draft') returning id`,
      [cur.templateId, cur.version + 1],
    );
    await pg.query(
      `insert into ref.claim_form_layout (template_id, insurer_id, version, field_map, status) values ($1, 9001, $2, '[]', 'published')`,
      [cur.templateId, cur.version + 2],
    );
    expect((await post(`/v1/layouts/${oldL.rows[0]!.id}/publish`, { code: code() })).json().error).toBe('stale_draft');
    await pg.query(`delete from ref.claim_form_layout where id = $1`, [oldL.rows[0]!.id]);
  });

  it('초안 템플릿을 지우면 그 밑 배치 초안도 지운다', async () => {
    const r = await post('/v1/templates', { fromId: (await get('/v1/templates')).json().templates.at(-1).id });
    expect((await del(`/v1/templates/${r.json().id}`)).json()).toEqual({ ok: true });
    expect((await pg.query(`select 1 from ref.claim_form_layout where template_id = $1`, [r.json().id])).rows).toEqual([]);
  });

  it('편집은 활동 기록에 남는다', async () => {
    expect(await events()).toEqual(
      expect.arrayContaining(['document.upload', 'document.edit', 'tag.create', 'layout.draft', 'layout.publish', 'template.draft', 'template.publish', 'template.delete']),
    );
  });

  it('사전 요청이 DELETE 를 허용한다', async () => {
    const pre = await app.inject({
      method: 'OPTIONS',
      url: '/v1/layouts/x',
      headers: { origin: 'https://internal.example.com', 'access-control-request-method': 'DELETE' },
    });
    expect(pre.headers['access-control-allow-methods']).toContain('DELETE');
  });
});
