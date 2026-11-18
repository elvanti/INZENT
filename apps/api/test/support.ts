// 통합 테스트 공통: 실제 마이그레이션을 적용한 PGlite + bz_app 권한 DbRunner + 조립한 앱.
import { randomBytes } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import type { MailMessage } from '@bozone/shared';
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

export async function startTestApp(): Promise<TestApp> {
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
    mailer: { send: async (m) => (mails.push(m), { messageId: String(mails.length) }) },
    webBaseUrl: ORIGIN,
    allowedOrigins: [ORIGIN],
    now: () => clock.now,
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
