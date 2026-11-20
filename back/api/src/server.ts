// API 서버 진입점. 개발: `pnpm --filter @bozone/api dev`(BZ_DEV_PGLITE=1이면 로컬 PostgreSQL 없이 인메모리 DB).
// 운영 빌드·컨테이너는 TASK-090. 운영 풀은 bz_app·bz_crypto로 각각 로그인하고, 시작할 때 assertAppRole로 특권 연결을 거부한다.
import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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

async function devPglite(seed: boolean): Promise<{ db: DbRunner; close: () => Promise<void> }> {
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
  if (seed) await devSeed(p);
  // PGlite는 슈퍼유저 연결 하나뿐이라 트랜잭션마다 앱 역할로 내린다(운영과 같은 정책 경로)
  return {
    db: createDbRunner(drizzle({ client: p }) as unknown as AnyDb, { lowerRole: 'bz_app' }),
    close: () => p.close(),
  };
}

/**
 * 개발 시드(BZ_DEV_SEED=1, 인메모리 PGlite 전용 — config가 운영·실 DB에서 거부): data/ 청구 양식을 게시본으로,
 * 이름에 '(개발용)'이 붙은 가짜 보험사(팩스번호 없음)를 업권마다. 실제 게시·보험사 마스터는 data/ + jobs seed import(TASK-052)로만.
 */
async function devSeed(p: { query: (q: string, v?: unknown[]) => Promise<unknown> }): Promise<void> {
  // data/ 위치: 번들(dist/) 실행에서는 BZ_DATA_DIR 로 주입한다. 지정하지 않으면 소스 실행 기준 저장소 루트의 data/ 다.
  const dataDir = process.env.BZ_DATA_DIR || fileURLToPath(new URL('../../../data/', import.meta.url));
  const dir = `${join(dataDir, 'claim-templates')}/`;
  // .old 표식 디렉터리(참조 전용, ARCHITECTURE.md §9)는 읽지 않는다. 파일 표식(v1.old.json)은 아래 이름 패턴이 거른다.
  for (const line of readdirSync(dir, { withFileTypes: true }).filter(
    (d) => d.isDirectory() && !d.name.endsWith('.old'),
  ))
    for (const f of readdirSync(`${dir}${line.name}`).filter((x) => /^v\d+\.json$/.test(x))) {
      const raw = JSON.parse(readFileSync(`${dir}${line.name}/${f}`, 'utf8')) as { line: string; version: number };
      await p.query(
        `insert into ref.claim_template (line, version, status, schema, published_at) values ($1::app.insurance_line, $2, 'published', $3::jsonb, now())`,
        [raw.line, raw.version, JSON.stringify(raw)],
      );
    }
  const insurers = [
    [9001, 'dev-ga', '(개발용) 가나손해보험', '(개발)가나'],
    [9002, 'dev-da', '(개발용) 다라생명', '(개발)다라'],
    [9003, 'dev-ma', '(개발용) 마바화재', '(개발)마바'],
  ] as const;
  // 고객 동의서(개발용 버전, 본문 해시는 0 — 실제 동의서 원문·버전은 법률 검토 후 data/로, N41)
  for (const t of ['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation'])
    await p.query(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, effective_at) values ($1, 'dev-1', decode(repeat('00', 32), 'hex'), $2, now() - interval '1 day')`,
      [t, `dev/consent/${t}`],
    );
  for (const [id, code, name, short] of insurers) {
    await p.query(`insert into ref.insurer (id, code, name, short_name) values ($1, $2, $3, $4)`, [
      id,
      code,
      name,
      short,
    ]);
    for (const line of ['non_life', 'life', 'pet', 'liability'])
      await p.query(`insert into ref.insurer_line (insurer_id, line) values ($1, $2::app.insurance_line)`, [id, line]);
  }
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
  const store = c.BZ_DEV_PGLITE === '1' ? await devPglite(c.BZ_DEV_SEED === '1') : await pgPools(c);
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
// 번들(dist/server.js)에서도 맞도록 실제 경로로 비교한다(심볼릭 링크·/tmp → /private/tmp, 공백·한글 경로의 URL 인코딩).
const isMain = (() => {
  const arg = process.argv[1];
  if (!arg) return false;
  try {
    return import.meta.url === pathToFileURL(realpathSync(arg)).href;
  } catch {
    return false;
  }
})();
if (isMain || process.argv[1]?.endsWith('server.ts')) {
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
