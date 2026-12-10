import { mkdtempSync, rmSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { formPdfStore, FsObjectStore, signHs256 } from '@inzent/server-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../src/app';
import { createDb } from '../src/db';

// 고객 인증 링크 쿠폰 지급(0055): 이메일로 소속을 찾아 사람 몫·공용분에 넣는다
vi.setConfig({ testTimeout: 60_000 });
const u = (x: string) => `00000000-0000-4000-8000-0000000000${x}`;
const OP = u('a1');
const T = u('c1');
const OWNER = u('d1');
const PLANNER = u('d2');
const JWT = randomBytes(32);
const bucket = mkdtempSync(join(tmpdir(), 'admin-coupon-'));
let pg: PGlite;
let app: FastifyInstance;
let token = '';

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  await pg.query(
    `insert into app.operator_account (id, email, name, status, password_hash, totp_secret_enc) values ($1, 'op@example.com', '운영자', 'active', 'x', '\\x01')`,
    [OP],
  );
  await pg.exec(`
    insert into app.tenant (id, kind, name) values ('${T}', 'solo', '가나 지점');
    insert into app.app_user (id, email, password_hash, name) values ('${OWNER}', 'boss@example.com', 'h', '지점장'), ('${PLANNER}', 'pl@example.com', 'h', '설계사');
    insert into app.membership (tenant_id, user_id, role, status, joined_at) values ('${T}', '${OWNER}', 'owner', 'active', now()), ('${T}', '${PLANNER}', 'planner', 'active', now());`);
  app = await buildApp({
    db: createDb(pg, { lowerRole: 'bz_operator' }),
    jwtSecret: JWT,
    totpKey: randomBytes(32),
    allowedOrigin: 'https://internal.example.com',
    formPdf: formPdfStore(new FsObjectStore(bucket)),
  });
  const t = Math.floor(Date.now() / 1000);
  token = signHs256(JWT, { use: 'op_access', sub: OP, iat: t, exp: t + 1800 });
}, 120_000);
afterAll(async () => {
  await app?.close();
  await pg?.close();
  rmSync(bucket, { recursive: true, force: true });
});

const auth = () => ({ authorization: `Bearer ${token}` });
const get = (url: string) => app.inject({ method: 'GET', url, headers: auth() });
const grant = (payload: object) => app.inject({ method: 'POST', url: '/v1/coupons/grant', payload, headers: auth() });

describe('쿠폰 지급', () => {
  it('이메일로 소속·몫을 찾고, 공용분(지점장 몫)과 사람 몫에 넣는다. 활동 기록이 남는다', async () => {
    const before = await get('/v1/coupons/accounts?email=BOSS@example.com');
    expect(before.json().items).toEqual([
      { tenantId: T, tenantName: '가나 지점', tenantKind: 'solo', userId: OWNER, userName: '지점장', role: 'owner', userBalance: 0, poolBalance: 0 },
    ]);
    expect((await grant({ tenantId: T, userId: null, quantity: 50, memo: '첫 지급' })).json()).toEqual({ balance: 50 });
    expect((await grant({ tenantId: T, userId: PLANNER, quantity: 2 })).json()).toEqual({ balance: 2 });
    expect((await get('/v1/coupons/accounts?email=pl@example.com')).json().items[0]).toMatchObject({ userBalance: 2, poolBalance: 50 });
    const ev = await pg.query<{ action: string; detail: { quantity: number } }>(`select action, detail from app.operator_event order by id`);
    expect(ev.rows.map((r) => [r.action, r.detail.quantity])).toEqual([
      ['coupon_grant', 50],
      ['coupon_grant', 2],
    ]);
    expect((await get('/v1/coupons/accounts?email=none@example.com')).json().items).toEqual([]);
  });

  it('구성원이 아니거나 수량이 틀리면 400, 로그인 없으면 401', async () => {
    const bad = await grant({ tenantId: T, userId: u('ff'), quantity: 1 });
    expect([bad.statusCode, bad.json().error]).toEqual([400, 'grant_rejected']);
    expect((await grant({ tenantId: T, userId: null, quantity: 0 })).statusCode).toBe(400);
    const anon = await app.inject({ method: 'POST', url: '/v1/coupons/grant', payload: { tenantId: T, userId: null, quantity: 1 } });
    expect(anon.statusCode).toBe(401);
  });
});
