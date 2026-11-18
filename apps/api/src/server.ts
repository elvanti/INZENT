// API 서버 진입점. 개발: `pnpm --filter @bozone/api dev`(BZ_DEV_PGLITE=1이면 로컬 PostgreSQL 없이 인메모리 DB).
// 운영 빌드·컨테이너는 TASK-090. 운영 풀은 bz_app·bz_crypto로 각각 로그인하고, 시작할 때 assertAppRole로 특권 연결을 거부한다.
import { assertAppRole, loadMigrations, migrate, MIGRATIONS_DIR } from '@bozone/db';
import type { Mailer } from '@bozone/shared';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { FsObjectStore } from './adapters/fs-object-store.js';
import { buildApp, type App } from './app.js';
import { LocalKeyProvider } from './auth/key-provider.js';
import { loadConfig, type Config } from './config.js';
import { createDbRunner, type AnyDb, type DbRunner } from './db.js';
import { loggerOptions } from './logging.js';

export interface Server {
  app: App;
  close(): Promise<void>;
}

async function devPglite(): Promise<{ db: DbRunner; close: () => Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const { citext } = await import('@electric-sql/pglite/contrib/citext');
  const { pg_trgm } = await import('@electric-sql/pglite/contrib/pg_trgm');
  const { drizzle } = await import('drizzle-orm/pglite');
  const p = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(p, loadMigrations(MIGRATIONS_DIR));
  await p.exec(
    `insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'local', 'active') on conflict do nothing`,
  );
  // PGlite는 슈퍼유저 연결 하나뿐이라 트랜잭션마다 앱 역할로 내린다(운영과 같은 정책 경로)
  return {
    db: createDbRunner(drizzle({ client: p }) as unknown as AnyDb, { lowerRole: 'bz_app' }),
    close: () => p.close(),
  };
}

async function pgPools(c: Config): Promise<{ db: DbRunner; close: () => Promise<void> }> {
  const app = new pg.Pool({ connectionString: c.BZ_DB_URL_APP, max: 10 });
  const crypto = new pg.Pool({ connectionString: c.BZ_DB_URL_CRYPTO ?? c.BZ_DB_URL_APP, max: 4 });
  const appDb = drizzlePg({ client: app }) as unknown as AnyDb;
  const cryptoDb = drizzlePg({ client: crypto }) as unknown as AnyDb;
  await assertAppRole(appDb);
  await assertAppRole(cryptoDb);
  return { db: createDbRunner(appDb, { cryptoDb }), close: async () => (await app.end(), await crypto.end()) };
}

/** 개발 전용 메일러: 메일 전문(재설정·초대 링크 토큰 포함)을 콘솔에 찍는다 — 그래서 운영 설정은 log 메일러를 거부한다(config.ts) */
function logMailer(): Mailer {
  let n = 0;
  return {
    async send(m) {
      n += 1;
      console.info(`[dev-mail ${n}] to=${m.to} subject=${m.subject}\n${m.text}`);
      return { messageId: `dev-${n}` };
    },
  };
}

export async function startServer(c: Config): Promise<Server> {
  const store = c.BZ_DEV_PGLITE === '1' ? await devPglite() : await pgPools(c);
  const app = await buildApp({
    logger: loggerOptions({ level: c.BZ_LOG_LEVEL }),
    auth: {
      db: store.db,
      jwtSecret: c.BZ_JWT_SECRET,
      pepper: c.BZ_PEPPER,
      keyProvider: new LocalKeyProvider(c.BZ_TOTP_KEY),
      totpKmsKeyVersion: c.BZ_TOTP_KMS_VERSION,
      mailer: logMailer(),
      objectStore: new FsObjectStore(c.BZ_OBJECT_DIR),
      webBaseUrl: c.BZ_WEB_BASE_URL,
      allowedOrigins: c.BZ_ALLOWED_ORIGINS,
    },
  });
  await app.ready();
  return {
    app,
    async close() {
      await app.close();
      await store.close();
    },
  };
}

// 직접 실행할 때만 listen
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('server.ts')) {
  const c = loadConfig(process.env);
  const s = await startServer(c);
  await s.app.listen({ port: c.PORT, host: c.HOST });
  const stop = async () => {
    await s.close();
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());
}
