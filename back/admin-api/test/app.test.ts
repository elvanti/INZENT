import { createHash, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import { LocalKeyProvider, totpAt, totpStep } from '@bozone/server-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { createDb } from '../src/db';

vi.setConfig({ testTimeout: 60_000 });
const ORIGIN = 'https://internal.example.com';
const TOKEN = 'setup-token-fake';
const SHA = 'ab'.repeat(32);
const TOTP_KEY = randomBytes(32);
let pg: PGlite;
let app: FastifyInstance;
let clock = Date.UTC(2026, 11, 3, 0, 0, 0);
const pdf = new TextEncoder().encode('%PDF-1.7 fake');

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  const tokenHash = createHash('sha256').update(TOKEN).digest();
  await pg.query(
    `insert into app.operator_account (id, email, name, setup_token_hash, setup_expires_at)
       values ('00000000-0000-4000-8000-0000000000a1', 'op@example.com', '운영자', $1, now() + interval '1 day')`,
    [tokenHash],
  );
  await pg.exec(`
    insert into ref.form_tag (grp, key, label) values ('doc', 'claim_form', '청구서'), ('line', 'dental', '치아');
    insert into ref.form_document (sha256, title) values ('\\x${SHA}', '가짜 청구서');
    insert into ref.form_document_tag select '\\x${SHA}', id from ref.form_tag where key = 'claim_form';
    insert into ref.claim_template (id, line, version, status, schema) values ('00000000-0000-4000-8000-0000000000c1', 'non_life', 900, 'draft', '{}');
    insert into ref.claim_form_layout (id, template_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
      values ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000c1', 1, 'x.pdf', '\\x${SHA}',
              '[{"source":"claimant.name","kind":"text","page":1,"x":1,"y":2}]', 'draft');`);
  app = await buildApp({
    db: createDb(pg, { lowerRole: 'bz_operator' }),
    jwtSecret: randomBytes(32),
    totpKey: TOTP_KEY,
    allowedOrigin: ORIGIN,
    now: () => clock,
    formPdf: { get: async (s) => (s === SHA ? pdf : null), has: async (s) => s === SHA, put: async () => undefined },
  });
}, 120_000);
afterAll(async () => {
  await app?.close();
  await pg?.close();
});

const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url, payload, headers });
const get = (url: string, token?: string, headers: Record<string, string> = {}) =>
  app.inject({ method: 'GET', url, headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
const secret = async () => {
  const r = await pg.query<{ e: Uint8Array }>(`select totp_secret_enc e from app.operator_account where email = 'op@example.com'`);
  return new LocalKeyProvider(TOTP_KEY).decrypt('totp_secret', r.rows[0]!.e);
};
const code = async () => totpAt(await secret(), totpStep(clock));
const events = async () =>
  (await pg.query<{ action: string }>(`select action from app.operator_event order by id`)).rows.map((r) => r.action);

let access = '';

describe('admin-api 인증', () => {
  it('설정: 잘못된 토큰 거부 → 비밀번호·TOTP 등록 → 코드 확인으로 active', async () => {
    expect((await post('/v1/setup/password', { token: 'nope', password: 'long-enough-pass' })).json().error).toBe('invalid_setup_token');
    expect((await post('/v1/setup/password', { token: TOKEN, password: 'short' })).statusCode).toBe(400);
    const r = await post('/v1/setup/password', { token: TOKEN, password: 'long-enough-pass' });
    expect(r.statusCode).toBe(200);
    expect(r.json().otpauthUri).toMatch(/^otpauth:\/\/totp\/inzent-internal/);
    expect((await post('/v1/setup/confirm', { token: TOKEN, code: '000000' })).json().error).toBe('invalid_code');
    const setupCode = await code();
    const done = await post('/v1/setup/confirm', { token: TOKEN, code: setupCode });
    expect(done.statusCode).toBe(200);
    // 설정을 마치면 바로 로그인된다(같은 30초 안에 같은 코드로 다시 로그인하지 않아도 되게)
    expect(done.json()).toMatchObject({ ok: true, expiresIn: 1800, operator: { email: 'op@example.com' } });
    expect((await get('/v1/me', done.json().accessToken)).json()).toMatchObject({ email: 'op@example.com' });
    // 그래도 같은 30초 안에 로그인하면 '방금 쓴 코드'라고 알려 준다(틀렸다고 하지 않는다)
    const { mfaToken } = (await post('/v1/login', { email: 'op@example.com', password: 'long-enough-pass' })).json();
    expect((await post('/v1/login/mfa', { mfaToken, code: setupCode })).json().error).toBe('code_used');
    const row = await pg.query<{ status: string; t: unknown }>(`select status, setup_token_hash t from app.operator_account`);
    expect(row.rows[0]).toEqual({ status: 'active', t: null });
    // 토큰은 한 번만
    expect((await post('/v1/setup/password', { token: TOKEN, password: 'long-enough-pass' })).statusCode).toBe(400);
  });

  it('로그인: 비밀번호 → MFA → access. 같은 코드는 다시 못 쓴다', async () => {
    expect((await post('/v1/login', { email: 'op@example.com', password: 'wrong-password' })).json().error).toBe('invalid_credentials');
    expect((await post('/v1/login', { email: 'none@example.com', password: 'x' })).statusCode).toBe(401);
    clock += 60_000;
    const { mfaToken } = (await post('/v1/login', { email: 'OP@example.com', password: 'long-enough-pass' })).json();
    // MFA 대기 토큰은 access 로 못 쓴다
    expect((await get('/v1/me', mfaToken)).statusCode).toBe(401);
    const c = await code();
    const r = await post('/v1/login/mfa', { mfaToken, code: c });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ expiresIn: 1800, operator: { email: 'op@example.com', name: '운영자' } });
    access = r.json().accessToken;
    expect((await post('/v1/login/mfa', { mfaToken, code: c })).json().error).toBe('code_used');
    expect((await post('/v1/login/mfa', { mfaToken, code: '000000' })).statusCode).toBe(401);
    expect(await events()).toEqual([
      'setup.password',
      'setup.done',
      'login.mfa_fail',
      'login.fail',
      'login.fail',
      'login.ok',
      'login.mfa_fail',
      'login.mfa_fail',
    ]);
  });

  it('access 토큰: 만료·누락은 401', async () => {
    expect((await get('/v1/me')).statusCode).toBe(401);
    expect((await get('/v1/me', access)).json()).toMatchObject({ email: 'op@example.com' });
    clock += 31 * 60_000;
    expect((await get('/v1/me', access)).statusCode).toBe(401);
    clock -= 31 * 60_000;
  });

  it('출처: 내부 도구 주소만 허용(사전 요청 포함)', async () => {
    expect((await get('/v1/me', access, { origin: 'https://evil.example.com' })).statusCode).toBe(403);
    const ok = await get('/v1/me', access, { origin: ORIGIN });
    expect(ok.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(ok.headers['cache-control']).toBe('no-store');
    const pre = await app.inject({ method: 'OPTIONS', url: '/v1/login', headers: { origin: ORIGIN, 'access-control-request-method': 'POST' } });
    expect(pre.statusCode).toBe(204);
    expect(pre.headers['access-control-allow-headers']).toContain('authorization');
  });
});

describe('admin-api 열람', () => {
  it('원본 양식: 태그 거르기·PDF', async () => {
    const all = (await get('/v1/documents', access)).json().documents;
    expect(all).toEqual([{ sha256: SHA, title: '가짜 청구서', insurerId: null, bytes: null, tags: ['doc:claim_form'], layoutCount: 1 }]);
    expect((await get('/v1/documents?tag=line:dental', access)).json().documents).toEqual([]);
    expect((await get('/v1/tags', access)).json().tags).toHaveLength(2);
    const p = await get(`/v1/documents/${SHA}/pdf`, access);
    expect(p.headers['content-type']).toBe('application/pdf');
    expect(p.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect((await get(`/v1/documents/${'cd'.repeat(32)}/pdf`, access)).statusCode).toBe(404);
    expect((await get(`/v1/documents/${SHA}/pdf`)).statusCode).toBe(401);
  });

  it('템플릿·배치 목록과 상세', async () => {
    const ts = (await get('/v1/templates', access)).json().templates as { id: string; layoutCount: number }[];
    expect(ts.find((t) => t.id.endsWith('c1'))?.layoutCount).toBe(1);
    const ls = (await get('/v1/layouts?templateId=00000000-0000-4000-8000-0000000000c1', access)).json().layouts;
    expect(ls).toEqual([expect.objectContaining({ basePdfSha256: SHA, fieldCount: 1, insurerId: null })]);
    const d = (await get('/v1/layouts/00000000-0000-4000-8000-0000000000d1', access)).json();
    expect(d.fieldMap[0].source).toBe('claimant.name');
    expect((await get('/v1/templates/00000000-0000-4000-8000-000000000000', access)).statusCode).toBe(404);
  });

  it('비활성화(jobs)하면 가진 토큰도 바로 못 쓴다', async () => {
    await pg.exec(`update app.operator_account set status = 'disabled'`);
    expect((await get('/v1/me', access)).statusCode).toBe(401);
  });
});
