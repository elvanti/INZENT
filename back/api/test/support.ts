// 통합 테스트 공통: 실제 마이그레이션을 적용한 PGlite + bz_app 권한 DbRunner + 조립한 앱.
import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import type { Mailer, MailMessage } from '@bozone/shared';
import { FakeObjectStore } from '@bozone/shared/fakes';
import { drizzle } from 'drizzle-orm/pglite';
import { buildApp, type App } from '../src/app';
import type { AuthDeps } from '../src/auth/config';
import { LocalKeyProvider } from '../src/auth/key-provider';
import { createDbRunner } from '../src/db';

export const ORIGIN = 'https://app.example.com';
export const PW = 'correct horse battery';

export interface TestApp {
  app: App;
  pg: PGlite;
  mails: MailMessage[];
  clock: { now: number };
  close(): Promise<void>;
}

/** 통합 테스트는 모든 요청이 같은 루프백 IP라 IP 축 한도만 넓힌다(계정 축 규칙은 그대로). realRateLimits면 기본값 그대로 */
export async function startTestApp(
  opts: { realRateLimits?: boolean; rateRules?: AuthDeps['rateRules']; mailer?: Mailer } = {},
): Promise<TestApp> {
  const pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  await pg.exec(`insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'local', 'active')`);
  const mails: MailMessage[] = [];
  const clock = { now: Date.parse('2026-11-18T10:00:00Z') };
  const deps: AuthDeps = {
    db: createDbRunner(drizzle({ client: pg }), { lowerRole: 'bz_app' }),
    jwtSecret: randomBytes(32),
    pepper: randomBytes(32),
    keyProvider: new LocalKeyProvider(randomBytes(32)),
    totpKmsKeyVersion: 1,
    mailer: opts.mailer ?? { send: async (m) => (mails.push(m), { messageId: String(mails.length) }) },
    objectStore: new FakeObjectStore(),
    webBaseUrl: ORIGIN,
    allowedOrigins: [ORIGIN],
    now: () => clock.now,
    ...(!opts.realRateLimits && {
      rateRules: {
        loginPerIp: { max: 100_000, windowSec: 900 },
        resetPerIp: { max: 100_000, windowSec: 3600 },
        ...opts.rateRules,
      },
    }),
  };
  const app = await buildApp({ auth: deps });
  await app.ready();
  return {
    app,
    pg,
    mails,
    clock,
    async close() {
      await app.close();
      await pg.close();
    },
  };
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
} from '@bozone/crypto-core';
import { totpAt, totpStep } from '../src/auth/totp';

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
  const dek = await createDataKey(uuidV7());
  const wraps = [];
  for (const k of rk.keys) {
    const w = await wrapDek(dek, { deviceKeyId: k.deviceKeyId, alg: k.alg, publicKey: unb64(k.publicKey) }, { tenantId });
    wraps.push({ deviceKeyId: k.deviceKeyId, alg: w.alg, enc: b64(w.enc), wrappedDek: b64(w.wrappedDek) });
  }
  const envelope = await encryptField(dek, { tenantId, fieldTypeId }, plaintext);
  return { dek, dataKey: { id: dek.id, generation: rk.generation as number, wraps }, envelope };
}
