// admin-api 진입점. DB 는 bz_operator 로 로그인한 풀만 받는다(다른 역할이면 시작하지 않는다).
import { formPdfDir, formPdfStore, S3ObjectStore } from '@bozone/server-core';
import pg from 'pg';
import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { createDb } from './db.js';

async function main() {
  const c = loadConfig(process.env, (m) => console.warn(JSON.stringify({ level: 'warn', msg: m })));
  const pool = new pg.Pool({ connectionString: c.BZ_ADMIN_DB_URL, max: 5 });
  const who = await pool.query<{ u: string }>('select current_user as u');
  if (who.rows[0]?.u !== 'bz_operator') throw new ConfigError('BZ_ADMIN_DB_URL: bz_operator 로 로그인해야 한다');
  const formPdf = c.BZ_FORMS_S3_BUCKET
    ? formPdfStore(
        S3ObjectStore.create({
          bucket: c.BZ_FORMS_S3_BUCKET,
          region: c.BZ_S3_REGION,
          endpoint: c.BZ_S3_ENDPOINT,
          forcePathStyle: c.BZ_S3_FORCE_PATH_STYLE === '1',
          credentials: { accessKeyId: c.BZ_FORMS_S3_ACCESS_KEY_ID!, secretAccessKey: c.BZ_FORMS_S3_SECRET_ACCESS_KEY! },
        }),
      )
    : formPdfDir(c.BZ_FORMS_DIR);
  const app = await buildApp({
    db: createDb(pool),
    jwtSecret: c.BZ_ADMIN_JWT_SECRET,
    totpKey: c.BZ_ADMIN_TOTP_KEY,
    allowedOrigin: c.BZ_ADMIN_ALLOWED_ORIGIN,
    trustProxyCidrs: c.BZ_TRUST_PROXY_CIDRS,
    formPdf,
    logger: true,
  });
  const stop = async () => {
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
  await app.listen({ port: c.PORT, host: c.HOST });
}

main().catch((e: unknown) => {
  // 접속 URL(비밀번호)이 오류에 섞이지 않게 메시지만, URL 형태는 가린다
  const msg = e instanceof Error ? e.message : String(e);
  console.error(JSON.stringify({ level: 'fatal', msg: msg.replace(/postgres(ql)?:\/\/\S+/g, 'postgres://***') }));
  process.exit(1);
});
