import { createHash, randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import type { MailMessage } from '@inzent/shared';
import { FakeObjectStore } from '@inzent/shared/fakes';
import { drizzle } from 'drizzle-orm/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp, type App } from '../src/app';
import type { AuthDeps } from '../src/auth/config';
import { LocalKeyProvider, totpAt, totpStep } from '@inzent/server-core';
import { createDbRunner } from '../src/db';

// TASK-015 done_when: 가입→로그인→access 만료→refresh 회전→이전 refresh 재사용 거부(계열 폐기), 복구 토큰 1회·만료,
// TOTP 등록·검증·백업 코드·실패 횟수 제한, TOTP 검증 후 새 access의 mfa_at 갱신, 초대 수락.
// DB는 실제 마이그레이션을 적용한 PGlite, API는 bz_app 권한으로 접근한다(운영과 같은 함수 경로).
// argon2id 해시가 기기에서 수백 ms라 전체 병렬 실행 중에는 기본 5초를 넘을 수 있다
vi.setConfig({ testTimeout: 60_000 });
const ORIGIN = 'https://app.example.com';
const mails: MailMessage[] = [];
let clock = Date.parse('2026-11-18T10:00:00Z');
let pg: PGlite;
let app: App;
let deps: AuthDeps;

beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  await pg.exec(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'local', 'active')`);
  deps = {
    db: createDbRunner(drizzle({ client: pg }), { lowerRole: 'bz_app' }),
    jwtSecret: randomBytes(32),
    pepper: randomBytes(32),
    keyProvider: new LocalKeyProvider(randomBytes(32)),
    totpKmsKeyVersion: 1,
    mailer: { send: async (m) => (mails.push(m), { messageId: String(mails.length) }) },
    objectStore: new FakeObjectStore(),
    webBaseUrl: ORIGIN,
    allowedOrigins: [ORIGIN],
    now: () => clock,
  };
  app = await buildApp({ auth: deps });
  await app.ready();
}, 120_000);
afterAll(async () => {
  await app?.close();
  await pg?.close();
});

const post = (url: string, body?: unknown, h: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url: `/v1/auth${url}`, payload: body as object | undefined, headers: h });
const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
const cookieOf = (r: { headers: Record<string, unknown> }) => {
  const c = String(r.headers['set-cookie'] ?? '');
  expect(c).toMatch(/^__Host-rt=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Strict; Max-Age=1209600$/);
  return c.split(';')[0]!;
};
const refresh = (cookie: string, origin: string | null = ORIGIN) => post('/refresh', undefined, { cookie, ...(origin && { origin }) });
const claims = (t: string) => JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;
const PW = 'correct horse battery';

async function signupLogin(email: string) {
  expect((await post('/signup', { email, password: PW, name: '테스트' })).statusCode).toBe(201);
  const r = await post('/login', { email, password: PW });
  expect(r.statusCode).toBe(200);
  return { access: r.json().accessToken as string, cookie: cookieOf(r) };
}

describe('가입·로그인·access', () => {
  it('가입 → 로그인: access(10분) + refresh 쿠키, 중복 가입 409, 짧은 비밀번호 400', async () => {
    const s = await signupLogin('a@x.com');
    expect(claims(s.access)).toMatchObject({ use: 'access', tid: null, dev: null, mfa_at: null, amr: ['pwd'] });
    expect((claims(s.access).exp as number) - (claims(s.access).iat as number)).toBe(600);
    expect((await post('/signup', { email: 'A@x.com', password: PW, name: '중복' })).statusCode).toBe(409);
    expect((await post('/signup', { email: 'b@x.com', password: 'short', name: 'x' })).statusCode).toBe(400);
  });

  it('틀린 비밀번호와 없는 계정은 같은 오류(계정 존재 노출 금지)', async () => {
    const a = await post('/login', { email: 'a@x.com', password: 'wrong password!!' });
    const b = await post('/login', { email: 'nobody@x.com', password: PW });
    expect([a.statusCode, b.statusCode]).toEqual([401, 401]);
    expect(a.json().error.code).toBe(b.json().error.code);
  });

  it('access는 10분 뒤 만료(401), Bearer 아닌 형식·위조 서명도 401', async () => {
    const { access } = await signupLogin('c@x.com');
    const t0 = clock;
    clock += 11 * 60 * 1000;
    expect((await post('/totp/setup', undefined, bearer(access))).statusCode).toBe(401);
    clock = t0;
    const [h, p] = access.split('.');
    expect((await post('/totp/setup', undefined, bearer(`${h}.${p}.AAAA`))).statusCode).toBe(401);
    expect((await post('/totp/setup', undefined, { authorization: access })).statusCode).toBe(401);
  });
});

describe('refresh 회전·재사용 탐지', () => {
  it('회전마다 새 쿠키·새 access, Origin 없거나 다르면 403', async () => {
    const { cookie } = await signupLogin('r1@x.com');
    expect((await refresh(cookie, null)).statusCode).toBe(403);
    expect((await refresh(cookie, 'https://evil.example')).statusCode).toBe(403);
    const r = await refresh(cookie);
    expect(r.statusCode).toBe(200);
    expect(cookieOf(r)).not.toBe(cookie);
    expect(r.json()).toMatchObject({userId:claims(r.json().accessToken).sub,activeTenantId:null});
    expect(r.json().accessToken).toBeTruthy();
  });

  it('방금 쓴 쿠키 재사용은 409(동시 탭), 오래된 쿠키 재사용은 계열 폐기 — 최신 쿠키도 401', async () => {
    const { cookie } = await signupLogin('r2@x.com');
    const r1 = await refresh(cookie);
    const latest = cookieOf(r1);
    expect((await refresh(cookie)).statusCode).toBe(409);
    await pg.exec(`update app.refresh_token set used_at = used_at - interval '1 minute' where used_at is not null`);
    const reuse = await refresh(cookie);
    expect(reuse.statusCode).toBe(401);
    expect(reuse.json().error.code).toBe('session_revoked');
    expect((await refresh(latest)).statusCode).toBe(401);
  });

  it('로그아웃하면 그 refresh는 더 못 쓰고, 남은 access 토큰도 만료 전에 바로 막힌다(401 unauthorized → 화면 reauth)', async () => {
    const { access, cookie } = await signupLogin('r3@x.com');
    expect((await post('/logout', undefined, { cookie, origin: ORIGIN })).statusCode).toBe(204);
    expect((await refresh(cookie)).statusCode).toBe(401);
    const r = await post('/totp/setup', undefined, bearer(access));
    expect(r.statusCode).toBe(401);
    expect(r.json().error.code).toBe('unauthorized');
  });

  it('비밀번호 확인 뒤 세션 생성 전에 재설정이 커밋되면 방금 만든 세션을 폐기하고 401(쿠키 없음)', async () => {
    expect((await post('/signup', { email: 'race@x.com', password: PW, name: '경합' })).statusCode).toBe(201);
    const anon = deps.db.anon;
    let calls = 0;
    // 로그인의 anon 호출: 1) 계정 조회 2) 세션 생성 — 2) 직전에 재설정이 커밋된 것처럼 계정 행을 바꾼다
    deps.db.anon = (async (fn: Parameters<typeof anon>[0]) => {
      if (++calls === 2)
        await pg.query(`update app.app_user set updated_at = updated_at + interval '1 second' where email = 'race@x.com'`);
      return anon(fn);
    }) as typeof anon;
    try {
      const r = await post('/login', { email: 'race@x.com', password: PW });
      expect(r.statusCode).toBe(401);
      expect(r.headers['set-cookie']).toBeUndefined();
    } finally {
      deps.db.anon = anon;
    }
    const s = await pg.query<{ revoked: boolean }>(
      `select s.revoked_at is not null as revoked from app.auth_session s join app.app_user u on u.id = s.user_id where u.email = 'race@x.com'`,
    );
    expect(s.rows).toEqual([{ revoked: true }]);
  });

  it('DB 장애로 refresh 가 실패하면 500 이고 쿠키를 지우지 않는다(멀쩡한 세션을 로그아웃시키지 않음)', async () => {
    const { cookie } = await signupLogin('r4@x.com');
    const anon = deps.db.anon;
    deps.db.anon = () => Promise.reject(new Error('connection terminated'));
    try {
      const r = await refresh(cookie);
      expect(r.statusCode).toBe(500);
      expect(r.headers['set-cookie']).toBeUndefined();
    } finally {
      deps.db.anon = anon;
    }
    expect((await refresh(cookie)).statusCode).toBe(200);
  });
});

describe('비밀번호 재설정(복구 토큰 1회·만료)', () => {
  const tokenFromMail = () => /#token=([A-Za-z0-9_-]+)/.exec(mails.at(-1)!.text)![1]!;

  it('없는 email도 같은 202·메일 없음, 있는 email은 메일 → 1회 재설정, 기존 세션 폐기', async () => {
    const before = mails.length;
    expect((await post('/password-reset/request', { email: 'nobody@x.com' })).statusCode).toBe(202);
    expect(mails.length).toBe(before);
    const { cookie } = await signupLogin('p@x.com');
    expect((await post('/password-reset/request', { email: 'p@x.com' })).statusCode).toBe(202);
    const token = tokenFromMail();
    expect((await post('/password-reset/confirm', { token, password: 'new password 123' })).statusCode).toBe(204);
    expect((await post('/password-reset/confirm', { token, password: 'other password 1' })).statusCode).toBe(400);
    expect((await refresh(cookie)).statusCode).toBe(401);
    expect((await post('/login', { email: 'p@x.com', password: PW })).statusCode).toBe(401);
    expect((await post('/login', { email: 'p@x.com', password: 'new password 123' })).statusCode).toBe(200);
  });

  it('30분 지난 토큰은 거부', async () => {
    await post('/password-reset/request', { email: 'p@x.com' });
    const token = tokenFromMail();
    await pg.exec(`update app.password_reset_token set expires_at = now() - interval '1 second' where used_at is null`);
    expect((await post('/password-reset/confirm', { token, password: 'another password' })).statusCode).toBe(400);
  });
});

describe('TOTP·백업 코드·step-up', () => {
  let secret: Buffer;
  let recovery: string[];
  const code = (offset = 0) => totpAt(secret, totpStep(clock) + offset);
  const b32decode = (s: string) => {
    const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let v = 0;
    const out: number[] = [];
    for (const ch of s) {
      v = (v << 5) | A.indexOf(ch);
      bits += 5;
      if (bits >= 8) {
        out.push((v >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return Buffer.from(out);
  };

  it('등록: setup → 코드 확인 → 백업 코드 10개(한 번만 보여줌), 이후 로그인은 MFA 필요', async () => {
    const { access } = await signupLogin('t@x.com');
    const s = await post('/totp/setup', undefined, bearer(access));
    expect(s.statusCode).toBe(200);
    expect(s.json().otpauthUri).toMatch(/^otpauth:\/\/totp\/INZENT%3At%40x\.com\?secret=/);
    secret = b32decode(s.json().secret);
    expect((await post('/totp/confirm', { code: '000000' }, bearer(access))).statusCode).toBe(401);
    const c = await post('/totp/confirm', { code: code() }, bearer(access));
    expect(c.statusCode).toBe(200);
    recovery = c.json().recoveryCodes;
    expect(recovery).toHaveLength(10);
    expect((await post('/totp/setup', undefined, bearer(access))).statusCode).toBe(409);
    const l = await post('/login', { email: 't@x.com', password: PW });
    expect(l.json()).toEqual({ mfaRequired: true, mfaToken: expect.any(String) });
    expect(l.headers['set-cookie']).toBeUndefined();
  });

  it('MFA 로그인: 맞는 코드 → 세션(amr otp, mfa_at), 같은 코드 재사용(replay) 거부', async () => {
    clock += 30_000;
    const mfaToken = (await post('/login', { email: 't@x.com', password: PW })).json().mfaToken;
    const r = await post('/login/mfa', { mfaToken, code: code() });
    expect(r.statusCode).toBe(200);
    expect(claims(r.json().accessToken)).toMatchObject({ amr: ['pwd', 'otp'], mfa_at: Math.floor(clock / 1000) });
    cookieOf(r);
    expect((await post('/login/mfa', { mfaToken, code: code() })).statusCode).toBe(401);
  });

  it('MFA 대기 토큰은 5분 만료이고 access로 쓸 수 없다', async () => {
    const mfaToken = (await post('/login', { email: 't@x.com', password: PW })).json().mfaToken;
    expect((await post('/totp/setup', undefined, bearer(mfaToken))).statusCode).toBe(401);
    const t0 = clock;
    clock += 6 * 60 * 1000;
    expect((await post('/login/mfa', { mfaToken, code: code() })).statusCode).toBe(401);
    clock = t0;
  });

  it('백업 코드: 1번만 로그인에 쓸 수 있다', async () => {
    const mfa = () => post('/login', { email: 't@x.com', password: PW }).then((r) => r.json().mfaToken as string);
    const r = await post('/login/mfa', { mfaToken: await mfa(), recoveryCode: recovery[0] });
    expect(r.statusCode).toBe(200);
    expect(claims(r.json().accessToken)).toMatchObject({ amr: ['pwd', 'rec'] });
    expect((await post('/login/mfa', { mfaToken: await mfa(), recoveryCode: recovery[0] })).statusCode).toBe(401);
  });

  it('step-up: TOTP 검증 후 새 access의 mfa_at이 갱신된다', async () => {
    clock += 60_000;
    const mfaToken = (await post('/login', { email: 't@x.com', password: PW })).json().mfaToken;
    const first = (await post('/login/mfa', { mfaToken, code: code() })).json().accessToken as string;
    clock += 10 * 60_000 - 1000; // access 만료 직전, MFA는 오래됨
    const up = await post('/totp/verify', { code: code() }, bearer(first));
    expect(up.statusCode).toBe(200);
    const c = claims(up.json().accessToken);
    expect(c.mfa_at as number).toBeGreaterThan(claims(first).mfa_at as number);
    expect(c.sid).toBe(claims(first).sid);
  });

  it('비밀번호 재설정 전에 받은 MFA 대기 토큰은 재설정 뒤 맞는 코드로도 세션을 만들 수 없다', async () => {
    clock += 16 * 60_000; // 계정 단위 MFA 시도 제한(15분) 창을 새로 연다 — 다음 잠금 테스트가 그 창을 쓴다
    const before = (await post('/login', { email: 't@x.com', password: PW })).json().mfaToken as string;
    expect((await post('/password-reset/request', { email: 't@x.com' })).statusCode).toBe(202);
    const token = /#token=([A-Za-z0-9_-]+)/.exec(mails.at(-1)!.text)![1]!;
    expect((await post('/password-reset/confirm', { token, password: PW })).statusCode).toBe(204);
    const r = await post('/login/mfa', { mfaToken: before, code: code() });
    expect([r.statusCode, r.json().error.code]).toEqual([401, 'mfa_expired']);
    // 재설정 뒤 새로 받은 토큰은 그대로 쓸 수 있다
    const after = (await post('/login', { email: 't@x.com', password: PW })).json().mfaToken as string;
    expect((await post('/login/mfa', { mfaToken: after, code: code() })).statusCode).toBe(200);
  });

  it('틀린 코드 5번이면 잠금(429), 잠긴 동안은 맞는 코드도 거부', async () => {
    clock += 60_000;
    const mfaToken = (await post('/login', { email: 't@x.com', password: PW })).json().mfaToken;
    for (let i = 0; i < 5; i++) expect((await post('/login/mfa', { mfaToken, code: '123456' === code() ? '654321' : '123456' })).statusCode).toBe(401);
    expect((await post('/login/mfa', { mfaToken, code: code() })).statusCode).toBe(429);
  });
});

describe('초대 수락', () => {
  it('초대 email 본인만, 1회', async () => {
    const owner = await signupLogin('own@x.com');
    const tenant = (await pg.query<{ id: string }>(`select tenant_id id from app.membership m join app.app_user u on u.id = m.user_id where u.email = 'own@x.com'`)).rows[0]!.id;
    const ownerId = claims(owner.access).sub as string;
    const raw = randomBytes(32).toString('base64url');
    await pg.query(
      `insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by) values ($1, 'inv@x.com', 'planner', $2, now() + interval '1 day', $3)`,
      [tenant, createHash('sha256').update(raw).digest(), ownerId],
    );
    const stranger = await signupLogin('stranger@x.com');
    expect((await post('/invitations/accept', { token: raw }, bearer(stranger.access))).statusCode).toBe(400);
    const invitee = await signupLogin('inv@x.com');
    const ok = await post('/invitations/accept', { token: raw }, bearer(invitee.access));
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toEqual({ tenantId: tenant });
    expect((await post('/invitations/accept', { token: raw }, bearer(invitee.access))).statusCode).toBe(400);
  });
});
