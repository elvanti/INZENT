// 통합 테스트 공통: 실제 마이그레이션을 적용한 PGlite + bz_app 권한 DbRunner + 조립한 앱.
import { createHash, randomBytes } from 'node:crypto';
import type { Writable } from 'node:stream';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR, type SqlClient } from '@inzent/db';
import { inPersonSignPreview, type Mailer, type MailMessage } from '@inzent/shared';
import { FakeObjectStore } from '@inzent/shared/fakes';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle } from 'drizzle-orm/pglite';
import pgDriver from 'pg';
import { buildApp, type App } from '../src/app';
import type { AuthDeps } from '../src/auth/config';
import { LocalKekProvider } from '../src/adapters/kms';
import { LocalKeyProvider, TenantFaxVendors, totpAt, totpStep, type FaxVendor } from '@inzent/server-core';
import { createDbRunner } from '../src/db';
import { loggerOptions } from '../src/logging';

export const ORIGIN = 'https://app.example.com';
export const PW = 'correct horse battery';

export interface TestApp {
  app: App;
  pg: PGlite;
  mails: MailMessage[];
  clock: { now: number };
  /** 앱이 쓰는 의존성(장애 주입 테스트용 — 예: db.anon 을 잠깐 바꿔 끼운다) */
  deps: AuthDeps;
  close(): Promise<void>;
}

/**
 * 실 PostgreSQL(슈퍼유저 URL)에 테스트용 새 데이터베이스를 만들고 풀(max 8)로 연결한다. 풀이라 요청이 실제로 동시에 돈다
 * (PGlite 는 연결 하나라 직렬). DbRunner 는 PGlite 와 같이 트랜잭션마다 bz_app 으로 내려간다. 닫으면 데이터베이스를 지운다.
 * 테스트 코드는 PGlite 와 같은 query·exec 표면만 쓴다.
 */
/** pg 풀이 내야 하는 최소 표면(단위 테스트에서 가짜로 바꿀 수 있게) */
export interface PoolLike {
  query(q: string, p?: unknown[]): Promise<{ rows: unknown[] } | { rows: unknown[] }[]>;
  connect(): Promise<{ query(q: string, p?: unknown[]): Promise<{ rows: unknown[] }>; release(): void }>;
}
/**
 * pg 풀을 migrate() 의 SqlClient 로 맞춘다(back/db/test/harness.ts poolRunner 와 같은 방식). transaction 은 연결 하나를 빌려
 * begin → fn → commit(실패하면 rollback), 끝나면 반환한다. 여러 문장(exec)은 결과 배열이 오므로 마지막 것을 쓴다.
 */
export function poolClient(pool: PoolLike): SqlClient {
  const rowsOf = <T>(r: { rows: unknown[] } | { rows: unknown[] }[]) =>
    ((Array.isArray(r) ? r.at(-1)?.rows : r.rows) ?? []) as T[];
  return {
    query: async <T>(q: string, p?: unknown[]) => ({ rows: rowsOf<T>(await pool.query(q, p)) }),
    exec: (q: string) => pool.query(q),
    async transaction<T>(fn: (tx: SqlClient) => Promise<T>): Promise<T> {
      const c = await pool.connect();
      try {
        await c.query('begin');
        const out = await fn({
          query: async <R>(q: string, p?: unknown[]) => ({ rows: (await c.query(q, p)).rows as R[] }),
          exec: (q: string) => c.query(q),
        } as SqlClient);
        await c.query('commit');
        return out;
      } catch (e) {
        await c.query('rollback').catch(() => undefined);
        throw e;
      } finally {
        c.release();
      }
    },
  };
}

async function realPg(url: string): Promise<{ pg: PGlite; client: SqlClient; db: ReturnType<typeof drizzlePg> }> {
  const database = `bz_api_${randomBytes(6).toString('hex')}`;
  const urlFor = (db: string) => Object.assign(new URL(url), { pathname: `/${db}` }).toString();
  const admin = new pgDriver.Client({ connectionString: url });
  await admin.connect();
  await admin.query(`create database ${database}`);
  await admin.end();
  const pool = new pgDriver.Pool({ connectionString: urlFor(database), max: 8 });
  pool.on('error', () => undefined); // drop database … with (force) 가 유휴 연결을 끊을 때
  const client = poolClient(pool as unknown as PoolLike);
  const pg = {
    ...client,
    async close() {
      await pool.end();
      const a = new pgDriver.Client({ connectionString: url });
      await a.connect();
      await a.query(`drop database if exists ${database} with (force)`);
      await a.end();
    },
  };
  return { pg: pg as unknown as PGlite, client, db: drizzlePg({ client: pool }) };
}

/** 통합 테스트는 모든 요청이 같은 루프백 IP라 IP 축 한도만 넓힌다(계정 축 규칙은 그대로). realRateLimits면 기본값 그대로 */
export async function startTestApp(
  opts: {
    realRateLimits?: boolean;
    rateRules?: AuthDeps['rateRules'];
    mailer?: Mailer;
    pgUrl?: string;
    trustProxyCidrs?: readonly string[];
    /** 주면 warn 이상 로그 줄(JSON)을 여기에 모은다 */
    logLines?: string[];
    /** 서버 로그(trace)를 받을 스트림(G5 평문 누출 검사) */
    logStream?: Writable;
    /** 서버가 검증 뒤 받은 요청 본문을 모은다(G5: 서버가 받은 본문에 평문 없음) */
    bodies?: unknown[];
    /** 보험사 원본 양식 PDF 찾기(form-pdfs) */
    formPdf?: AuthDeps['formPdf'];
    /** 팩스 업체(가짜 팝빌). 주면 조직 설정 키와 상관없이 모든 조직이 이 업체를 쓴다(설정 저장은 따로 해야 한다) */
    faxVendor?: FaxVendor;
    /** CODEF 조회 가짜. 없으면 미청구 중계 경로가 503 */
    codef?: AuthDeps['codef'];
    /** 쿠폰 테스트 충전(개발·스테이징). 기본은 꺼짐(운영과 같다) */
    couponTestCharge?: boolean;
    /** 웹 푸시 발송(가짜). 없으면 알림 경로가 503 */
    push?: AuthDeps['push'];
    /** 소셜 로그인 업체(가짜). 없으면 소셜 로그인 경로가 404 */
    oauth?: AuthDeps['oauth'];
  } = {},
): Promise<TestApp> {
  // pgUrl: 실 PG 동시성 테스트(BZ_PG_URL 이 있을 때만, db-postgres CI 잡)
  const real = opts.pgUrl ? await realPg(opts.pgUrl) : undefined;
  const pg = real?.pg ?? (await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } }));
  // 준비 중 실패(마이그레이션 등)해도 DB·풀·생성한 실 PG 데이터베이스를 남기지 않는다 — 호출자는 close 를 받지 못한다
  let built: { close(): Promise<void> } | undefined;
  try {
  // 실 PG 는 SqlClient 어댑터(transaction 포함)로, PGlite 는 그대로 — 타입으로 SqlClient 를 강제한다
  const migrator: SqlClient = real?.client ?? pg;
  await migrate(migrator, loadMigrations(MIGRATIONS_DIR));
  await pg.exec(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'local', 'active'), (101, 'tenant_kek', 'local', 'active')`);
  const mails: MailMessage[] = [];
  const clock = { now: Date.parse('2026-11-18T10:00:00Z') };
  const deps: AuthDeps = {
    db: createDbRunner(real ? (real.db as unknown as ReturnType<typeof drizzle>) : drizzle({ client: pg }), {
      lowerRole: 'bz_app',
    }),
    jwtSecret: randomBytes(32),
    pepper: randomBytes(32),
    keyProvider: new LocalKeyProvider(randomBytes(32)),
    totpKmsKeyVersion: 1,
    kek: new LocalKekProvider(randomBytes(32)),
    mailer: opts.mailer ?? { send: async (m) => (mails.push(m), { messageId: String(mails.length) }) },
    objectStore: new FakeObjectStore(),
    ...(opts.formPdf && { formPdf: opts.formPdf }),
    ...(opts.codef && { codef: opts.codef }),
    ...(opts.couponTestCharge && { couponTestCharge: true }),
    ...(opts.push && { push: opts.push }),
    ...(opts.oauth && { oauth: opts.oauth }),
    ...(opts.faxVendor && {
      faxVendors: new TenantFaxVendors(new LocalKeyProvider(randomBytes(32)), () => opts.faxVendor!),
    }),
    webBaseUrl: ORIGIN,
    allowedOrigins: [ORIGIN],
    now: () => clock.now,
    ...(!opts.realRateLimits && {
      rateRules: {
        loginPerIp: { max: 100_000, windowSec: 900 },
        loginPerIpBlock: { max: 100_000, windowSec: 900 },
        resetPerIp: { max: 100_000, windowSec: 3600 },
        resetConfirmPerIp: { max: 100_000, windowSec: 3600 },
        signupPerIp: { max: 100_000, windowSec: 3600 },
        ...opts.rateRules,
      },
    }),
  };
  // 로그 수집: logStream(trace 전체, G5) 또는 logLines(warn 이상 줄)
  const logger = opts.logStream
    ? loggerOptions({ level: 'trace', stream: opts.logStream })
    : opts.logLines
      ? { level: 'warn', stream: { write: (l: string) => void opts.logLines!.push(l) } }
      : undefined;
  const app = await buildApp({ auth: deps, trustProxyCidrs: opts.trustProxyCidrs, ...(logger && { logger }) });
  built = app;
  if (opts.bodies) {
    const bodies = opts.bodies;
    app.addHook('preHandler', async (req) => {
      if (req.body !== undefined) bodies.push(req.body);
    });
  }
  await app.ready();
  return {
    app,
    pg,
    mails,
    clock,
    deps,
    async close() {
      await app.close();
      await pg.close();
    },
  };
  } catch (e) {
    await built?.close().catch(() => undefined);
    await pg.close().catch(() => undefined);
    throw e;
  }
}

export const claimsOf = (t: string) => JSON.parse(Buffer.from(t.split('.')[1]!, 'base64url').toString()) as Record<string, unknown>;
export const bearer = (t: string) => ({ authorization: `Bearer ${t}` });
export const mailToken = (m: MailMessage) => /#token=([A-Za-z0-9_-]+)/.exec(m.text)![1]!;

// ───────── 암호화 흐름 공통(브라우저 역할 = crypto-core) ─────────
import {
  createDataKey,
  encryptField,
  exportDevicePublicKey,
  generateDeviceKeyPair,
  uuidV7,
  wrapDek,
  type DeviceKeyPair,
} from '@inzent/crypto-core';

export const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64url');
export const unb64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));

function b32decode(s: string): Buffer {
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
}

export interface KeyedUser {
  userId: string;
  /** dev·tid가 든 토큰(MFA는 오래됐을 수 있음) */
  token: string;
  /** 최근 MFA 토큰 */
  fresh: string;
  kp: DeviceKeyPair;
  deviceId: string;
  totp: Buffer;
}

/** 조직(owner) + 초대한 planner 1명: 가입·수락·전환·첫 기기 등록·TOTP 등록·step-up까지 */
export async function orgWithKeyedPlanner(t: TestApp, tag: string): Promise<{ tenantId: string; ownerToken: string; planner: KeyedUser }> {
  const inject = (method: 'POST' | 'GET', url: string, token: string | null, payload?: unknown) =>
    t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
  const s = await inject('POST', '/auth/signup', null, { email: `o-${tag}@k.com`, password: PW, name: 'o' });
  const tenantId = s.json().tenantId as string;
  const ol = await inject('POST', '/auth/login', null, { email: `o-${tag}@k.com`, password: PW });
  const ownerToken = (await inject('POST', '/me/active-tenant', ol.json().accessToken, { tenantId })).json().accessToken as string;
  await inject('POST', '/tenant/invitations', ownerToken, { email: `p-${tag}@k.com`, role: 'planner' });
  const inv = mailToken(t.mails.at(-1)!);
  const ps = await inject('POST', '/auth/signup', null, { email: `p-${tag}@k.com`, password: PW, name: 'p' });
  let tok = (await inject('POST', '/auth/login', null, { email: `p-${tag}@k.com`, password: PW })).json().accessToken as string;
  await inject('POST', '/auth/invitations/accept', tok, { token: inv });
  tok = (await inject('POST', '/me/active-tenant', tok, { tenantId })).json().accessToken;
  const kp = await generateDeviceKeyPair();
  const reg = await inject('POST', '/devices/first', tok, { publicKey: b64(await exportDevicePublicKey(kp)), alg: 'hpke-p256-sha256-aes256gcm', platform: 'browser' });
  tok = reg.json().accessToken;
  const totp = b32decode((await inject('POST', '/auth/totp/setup', tok)).json().secret);
  await inject('POST', '/auth/totp/confirm', tok, { code: totpAt(totp, totpStep(t.clock.now)) });
  t.clock.now += 30_000;
  const fresh = (await inject('POST', '/auth/totp/verify', tok, { code: totpAt(totp, totpStep(t.clock.now)) })).json().accessToken as string;
  return { tenantId, ownerToken, planner: { userId: ps.json().userId, token: tok, fresh, kp, deviceId: reg.json().deviceId, totp } };
}

/** 소유자 기기 전부에 래핑한 새 DEK + 봉투 */
export async function encryptFor(t: TestApp, token: string, tenantId: string, ownerUserId: string, plaintext: Uint8Array, fieldTypeId: number) {
  const rk = (await t.app.inject({ method: 'GET', url: `/v1/recipient-keys?ownerUserId=${ownerUserId}`, headers: bearer(token) })).json();
  return sealForKeys(rk, tenantId, plaintext, fieldTypeId);
}

/** 받은 수신자 키(recipient-keys·공개 링크 keys 응답 모양) 전부에 래핑한 새 DEK + 봉투 */
export async function sealForKeys(
  rk: { generation: number; keys: { deviceKeyId: string; alg: string; publicKey: string }[] },
  tenantId: string,
  plaintext: Uint8Array,
  fieldTypeId: number,
) {
  const dek = await createDataKey(uuidV7());
  const wraps = [];
  for (const k of rk.keys) {
    const w = await wrapDek(dek, { deviceKeyId: k.deviceKeyId, alg: k.alg, publicKey: unb64(k.publicKey) }, { tenantId });
    wraps.push({ deviceKeyId: k.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
  }
  const envelope = await encryptField(dek, { tenantId, fieldTypeId }, plaintext);
  return { dek, dataKey: { id: dek.id, generation: rk.generation, wraps }, envelope };
}

/** 손해보험 서명 테스트에서 피보험자가 계약자와 수익자를 겸하는 경우를 명시한다. */
export async function setSelfParties(t: TestApp, token: string, claimId: string) {
  const url = '/v1/claims/' + claimId + '/parties';
  const headers = bearer(token);
  const { revision } = (await t.app.inject({ method: 'GET', url, headers })).json();
  const items = [
    { role: 'insured', name: '홍길동' },
    { role: 'contractor', sameAsRole: 'insured' },
    { role: 'beneficiary', sameAsRole: 'insured' },
  ];
  const saved = await t.app.inject({ method: 'PUT', url, headers, payload: { revision, items } });
  if (saved.statusCode !== 200)
    throw new Error('테스트 청구의 동일인 지정에 실패했습니다. ' + saved.json().error?.code);
}

/** 대면 서명 화면이 보내는 미리보기 해시(지금 청구 기준). 서버가 같은 글로 대조한다 */
export async function previewSha(t: TestApp, claimId: string): Promise<string> {
  const r = (
    await t.pg.query<{ claim_no: number; insured_name: string; insurers: string[] }>(
      `select c.claim_no::int as claim_no, c.insured_name,
         coalesce((select array_agg(coalesce(i.short_name, t.insurer_id::text) order by t.seq)
           from app.claim_target t left join ref.insurer i on i.id = t.insurer_id where t.claim_id = c.id), '{}') as insurers
       from app.claim c where c.id = $1`,
      [claimId],
    )
  ).rows[0]!;
  const text = inPersonSignPreview({ claimNo: r.claim_no, insuredName: r.insured_name, insurerNames: r.insurers });
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** 서명 대기·완료 전 대상 보험사 1곳(0086). 테스트용 보험사(id 9001)를 없으면 만든다. draft 청구에만 쓴다 */
export async function addTestTarget(t: TestApp, claimId: string): Promise<void> {
  await t.pg.query(
    "insert into ref.insurer (id, code, name, short_name) values (9001, 'test_target', '가상대상보험', '가상대상') on conflict do nothing",
  );
  await t.pg.query(
    `insert into app.claim_target (tenant_id, claim_id, seq, insurer_id)
     select c.tenant_id, c.id, 1, 9001 from app.claim c where c.id = $1
       and not exists (select 1 from app.claim_target x where x.claim_id = c.id)`,
    [claimId],
  );
}
