// API 서버 진입점. 개발: `pnpm --filter @yuzu/api dev`(BZ_DEV_PGLITE=1이면 로컬 PostgreSQL 없이 인메모리 DB).
// 운영 빌드·컨테이너는 TASK-090. 운영 풀은 bz_app·bz_crypto로 각각 로그인하고, 시작할 때 assertAppRole로 특권 연결을 거부한다.
import { CODEF_PUBLIC_KEY, codefPublicKeySpki, HttpCodefClient } from './adapters/codef/client.js';
import { WebPushSender } from './adapters/web-push/sender.js';
import {
  AppleOAuthProvider,
  HttpOAuthProvider,
  OAUTH_PROVIDERS,
  type OAuthProvider,
  type OAuthProviderId,
} from './adapters/oauth/providers.js';
import { startReminderLoop } from './modules/push/index.js';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertAppRole, loadMigrations, migrate, MIGRATIONS_DIR } from '@yuzu/db';
import { CUSTOMER_CONSENT_TYPES, legalBodyText, type Mailer, type SeedLegalDocument } from '@yuzu/shared';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import {
  formPdfDir,
  formPdfStore,
  FsObjectStore,
  LocalKeyProvider,
  S3ObjectStore,
  TenantFaxVendors,
} from '@yuzu/server-core';
import { LogMailer } from './adapters/mailer/log.js';
import { SmtpMailer, type SmtpMailerOptions } from './adapters/mailer/smtp.js';
import { buildApp, type App } from './app.js';
import { createKekProvider } from './adapters/kms/index.js';
import { couponTestChargeAllowed, isDir, loadConfig, type Config } from './config.js';
import { createDbRunner, type AnyDb, type DbRunner } from './db.js';
import { loggerOptions } from './logging.js';

export interface Server {
  app: App;
  close(): Promise<void>;
}

/** 실행 시 읽는 디렉터리. 기본값(소스 실행 기준)도 없으면 ENOENT 대신 어느 변수를 주입해야 하는지 알린다(R40 리뷰 R1). */
function requireDir(name: 'BZ_MIGRATIONS_DIR' | 'BZ_DATA_DIR', given: string | undefined, fallback: string): string {
  const dir = given ?? fallback;
  if (!isDir(dir))
    throw new Error(
      `설정 오류: ${name}: 경로 없음(${given ? '지정한 값' : '기본값'}). 번들 실행에서는 ${name} 를 주입한다`,
    );
  return dir;
}

async function devPglite(c: Config): Promise<{ db: DbRunner; close: () => Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite');
  const { pgcrypto } = await import('@electric-sql/pglite/contrib/pgcrypto');
  const { citext } = await import('@electric-sql/pglite/contrib/citext');
  const { pg_trgm } = await import('@electric-sql/pglite/contrib/pg_trgm');
  const { drizzle } = await import('drizzle-orm/pglite');
  const p = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(p, loadMigrations(requireDir('BZ_MIGRATIONS_DIR', c.BZ_MIGRATIONS_DIR, MIGRATIONS_DIR)));
  await p.exec(
    `insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values (1, 'totp_secret', 'local', 'active'), (101, 'tenant_kek', 'local', 'active')
       on conflict do nothing`,
  );
  if (c.BZ_DEV_SEED === '1')
    await devSeed(
      p,
      requireDir('BZ_DATA_DIR', c.BZ_DATA_DIR, fileURLToPath(new URL('../../../data/', import.meta.url))),
    );
  // PGlite는 슈퍼유저 연결 하나뿐이라 트랜잭션마다 앱 역할로 내린다(운영과 같은 정책 경로)
  return {
    db: createDbRunner(drizzle({ client: p }) as unknown as AnyDb, { lowerRole: 'bz_app' }),
    close: () => p.close(),
  };
}

/**
 * 개발 시드(BZ_DEV_SEED=1, 인메모리 PGlite 전용 — config가 운영·실 DB에서 거부): data/ 청구 양식을 게시본으로,
 * 이름에 '(개발용)'이 붙은 가짜 보험사(팩스번호 없음)를 업권마다, 그 보험사마다 실제 원본 배치 하나씩. 실제 게시·보험사 마스터는 data/ + jobs seed import(TASK-052)로만.
 */
async function devSeed(p: { query: (q: string, v?: unknown[]) => Promise<unknown> }, dataDir: string): Promise<void> {
  // data/ 위치: config BZ_DATA_DIR(번들 실행에서 주입). 지정하지 않으면 소스 실행 기준 저장소 루트의 data/ 다.
  const dir = `${join(dataDir, 'claim-templates')}/`;
  // .old 표식 디렉터리(참조 전용, ARCHITECTURE.md §9)는 읽지 않는다. 파일 표식(v1.old.json)은 아래 이름 패턴이 거른다.
  const templateIds = new Map<string, string>(); // "line/version" → id
  for (const line of readdirSync(dir, { withFileTypes: true }).filter(
    (d) => d.isDirectory() && !d.name.endsWith('.old'),
  ))
    for (const f of readdirSync(`${dir}${line.name}`).filter((x) => /^v\d+\.json$/.test(x))) {
      const raw = JSON.parse(readFileSync(`${dir}${line.name}/${f}`, 'utf8')) as { line: string; version: number };
      if (raw.version < 1) continue;
      const r = (await p.query(
        `insert into ref.claim_template (line, version, status, schema, published_at) values ($1::app.insurance_line, $2, 'published', $3::jsonb, now()) returning id::text`,
        [raw.line, raw.version, JSON.stringify(raw)],
      )) as { rows: { id: string }[] };
      templateIds.set(`${raw.line}/${raw.version}`, r.rows[0]!.id);
    }
  const insurers = [
    [9001, 'dev-ga', '(개발용) 가나손해보험', '(개발)가나'],
    [9002, 'dev-da', '(개발용) 다라생명', '(개발)다라'],
    [9003, 'dev-ma', '(개발용) 마바화재', '(개발)마바'],
  ] as const;
  // 고객 동의서: data/legal 의 실제 본문(운영은 seed:import 가 같은 파일을 넣는다)
  for (const t of CUSTOMER_CONSENT_TYPES) {
    const tdir = join(dataDir, 'legal', t);
    if (!existsSync(tdir)) continue;
    for (const f of readdirSync(tdir).filter((x) => /^v\d+\.json$/.test(x))) {
      const d = JSON.parse(readFileSync(join(tdir, f), 'utf8')) as SeedLegalDocument;
      const body = legalBodyText(d);
      await p.query(
        `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at)
         values ($1, $2, decode($3, 'hex'), $4, $5, $6, least($7::timestamptz, now()))`,
        [
          t,
          d.version,
          createHash('sha256').update(body, 'utf8').digest('hex'),
          `seed:legal/${t}/${d.version}`,
          body,
          d.requiresReconsent,
          d.effectiveAt,
        ],
      );
    }
  }
  for (const [id, code, name, short] of insurers) {
    await p.query(`insert into ref.insurer (id, code, name, short_name) values ($1, $2, $3, $4)`, [
      id,
      code,
      name,
      short,
    ]);
    for (const line of ['non_life', 'life', 'pet', 'liability', 'dental', 'mutual', 'other'])
      await p.query(`insert into ref.insurer_line (insurer_id, line) values ($1, $2::app.insurance_line)`, [id, line]);
  }
  // 원본 양식 미리보기용: 가짜 보험사마다 실제 보험사 배치를 하나씩 빌려 붙인다(원본 PDF 는 양식 버킷이나 BZ_FORMS_DIR 이 있어야 내려간다)
  const borrowed = [
    [9001, 'non_life/samsung_fire'],
    [9002, 'life/samsung_life'],
    [9003, 'non_life/db_insurance'],
    // 치아(치과치료확인서) — 같은 보험사라도 업권(템플릿)마다 배치가 따로다
    [9001, 'dental/samsung_fire'],
    [9002, 'dental/samsung_life'],
    [9003, 'dental/db_insurance'],
  ] as const;
  for (const [id, src] of borrowed) {
    const f = join(dataDir, 'claim-forms', src, 'v1.json');
    if (!existsSync(f)) continue;
    const l = JSON.parse(readFileSync(f, 'utf8')) as {
      templateLine: string;
      templateVersion: number;
      basePdf?: { key: string; sha256: string };
      fieldMap: unknown[];
    };
    const tpl = templateIds.get(`${l.templateLine}/${l.templateVersion}`);
    if (!tpl) continue;
    // 배치는 원본 양식 등록부(0043)를 참조한다
    if (l.basePdf)
      await p.query(
        `insert into ref.form_document (sha256, title) values (decode($1, 'hex'), $2) on conflict (sha256) do nothing`,
        [l.basePdf.sha256, l.basePdf.key],
      );
    await p.query(
      `insert into ref.claim_form_layout (template_id, insurer_id, version, base_pdf_key, base_pdf_sha256, field_map, status)
       values ($1, $2, 1, $3, decode($4, 'hex'), $5::jsonb, 'published')`,
      [tpl, id, l.basePdf?.key ?? null, l.basePdf?.sha256 ?? null, JSON.stringify(l.fieldMap)],
    );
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

/**
 * SMTP 설정(D-048). TLS 를 강제한다: 465(SECURE=1)는 연결부터 TLS, 그 밖은 BZ_SMTP_REQUIRE_TLS=1(기본)이면 STARTTLS 필수.
 * 0 은 config 가 개발 loopback(mailpit)에서만 허용한다(R42-M2).
 * 메일 본문에 재설정·초대 토큰이 들어가므로, STARTTLS 를 제거하는 중간자 공격 때 평문으로 떨어지지 않게 한다.
 */
export function smtpOptions(c: Config): SmtpMailerOptions {
  return {
    host: c.BZ_SMTP_HOST!,
    port: c.BZ_SMTP_PORT,
    secure: c.BZ_SMTP_SECURE === '1',
    requireTLS: c.BZ_SMTP_SECURE !== '1' && c.BZ_SMTP_REQUIRE_TLS === '1',
    auth: c.BZ_SMTP_USER && c.BZ_SMTP_PASSWORD ? { user: c.BZ_SMTP_USER, pass: c.BZ_SMTP_PASSWORD } : undefined,
    from: c.BZ_MAIL_FROM!,
  };
}

/** 메일러: 운영은 smtp 만(config 가 log·미지정을 거부한다). 개발 기본은 LogMailer. */
function mailerOf(c: Config): Mailer {
  return c.BZ_MAILER === 'smtp' ? SmtpMailer.create(smtpOptions(c)) : new LogMailer(c.BZ_ENV);
}

export async function startServer(c: Config): Promise<Server> {
  const store = c.BZ_DEV_PGLITE === '1' ? await devPglite(c) : await pgPools(c);
  // 파일 저장소(D-047): 운영은 s3 만(config 가 운영 fs 를 거부한다)
  const objectStore =
    c.BZ_OBJECT_STORE === 's3'
      ? S3ObjectStore.create({
          bucket: c.BZ_S3_BUCKET!,
          region: c.BZ_S3_REGION,
          endpoint: c.BZ_S3_ENDPOINT,
          forcePathStyle: c.BZ_S3_FORCE_PATH_STYLE === '1',
          credentials:
            c.BZ_S3_ACCESS_KEY_ID && c.BZ_S3_SECRET_ACCESS_KEY
              ? { accessKeyId: c.BZ_S3_ACCESS_KEY_ID, secretAccessKey: c.BZ_S3_SECRET_ACCESS_KEY }
              : undefined,
        })
      : new FsObjectStore(c.BZ_OBJECT_DIR);
  // 원본 양식 PDF: 양식 전용 버킷(읽기 전용 키). 없으면 개발 폴더
  const formPdf = c.BZ_FORMS_S3_BUCKET
    ? formPdfStore(
        S3ObjectStore.create({
          bucket: c.BZ_FORMS_S3_BUCKET,
          region: c.BZ_S3_REGION,
          endpoint: c.BZ_S3_ENDPOINT,
          forcePathStyle: c.BZ_S3_FORCE_PATH_STYLE === '1',
          credentials:
            c.BZ_FORMS_S3_ACCESS_KEY_ID && c.BZ_FORMS_S3_SECRET_ACCESS_KEY
              ? { accessKeyId: c.BZ_FORMS_S3_ACCESS_KEY_ID, secretAccessKey: c.BZ_FORMS_S3_SECRET_ACCESS_KEY }
              : undefined,
        }),
      )
    : formPdfDir(c.BZ_FORMS_DIR);
  const envPk = c.BZ_CODEF_PUBLIC_KEY ? codefPublicKeySpki(c.BZ_CODEF_PUBLIC_KEY) : null;
  const codefPk = envPk ?? CODEF_PUBLIC_KEY;
  // 상담 일정 알림(웹 푸시). 키 셋이 다 있을 때만(config 가 셋 다 또는 없음을 보장한다)
  const push =
    c.BZ_WEB_PUSH_PUBLIC_KEY && c.BZ_WEB_PUSH_PRIVATE_KEY && c.BZ_WEB_PUSH_SUBJECT
      ? new WebPushSender({
          publicKey: c.BZ_WEB_PUSH_PUBLIC_KEY,
          privateKey: c.BZ_WEB_PUSH_PRIVATE_KEY,
          subject: c.BZ_WEB_PUSH_SUBJECT,
        })
      : undefined;
  // 소셜 로그인: 키가 있는 업체만(config 가 ID·비밀 둘 다 또는 없음을 보장한다)
  const oauth = Object.fromEntries(
    OAUTH_PROVIDERS.flatMap((p): [OAuthProviderId, OAuthProvider][] => {
      if (p === 'apple') {
        const { BZ_OAUTH_APPLE_CLIENT_ID: clientId, BZ_OAUTH_APPLE_TEAM_ID: teamId } = c;
        const { BZ_OAUTH_APPLE_KEY_ID: keyId, BZ_OAUTH_APPLE_PRIVATE_KEY: privateKey } = c;
        return clientId && teamId && keyId && privateKey
          ? [[p, new AppleOAuthProvider({ clientId, teamId, keyId, privateKey })]]
          : [];
      }
      const k = p.toUpperCase() as 'NAVER' | 'KAKAO' | 'GOOGLE';
      const clientId = c[`BZ_OAUTH_${k}_CLIENT_ID`];
      const clientSecret = c[`BZ_OAUTH_${k}_CLIENT_SECRET`];
      return clientId && clientSecret ? [[p, new HttpOAuthProvider(p, { clientId, clientSecret })]] : [];
    }),
  );
  const app = await buildApp({
    logger: loggerOptions({ level: c.BZ_LOG_LEVEL }),
    trustProxyCidrs: c.BZ_TRUST_PROXY_CIDRS,
    auth: {
      db: store.db,
      jwtSecret: c.BZ_JWT_SECRET,
      pepper: c.BZ_PEPPER,
      deviceCodePepper: c.BZ_DEVICE_CODE_PEPPER,
      keyProvider: new LocalKeyProvider(c.BZ_TOTP_KEY),
      totpKmsKeyVersion: c.BZ_TOTP_KMS_VERSION,
      kek: createKekProvider(c) ?? undefined,
      mailer: mailerOf(c),
      objectStore,
      formPdf,
      // 조직마다 자기 팝빌 키(설정 화면). 서버 키가 없으면 팩스 자동 전송·설정이 꺼진다
      codef:
        c.BZ_CODEF_CLIENT_ID && c.BZ_CODEF_CLIENT_SECRET
          ? new HttpCodefClient({
              clientId: c.BZ_CODEF_CLIENT_ID,
              clientSecret: c.BZ_CODEF_CLIENT_SECRET,
              publicKey: codefPk,
              env: c.BZ_CODEF_ENV,
            })
          : undefined,
      push,
      oauth,
      faxVendors: c.BZ_FAX_CRED_KEY ? new TenantFaxVendors(new LocalKeyProvider(c.BZ_FAX_CRED_KEY)) : undefined,
      couponTestCharge: couponTestChargeAllowed(c.BZ_ENV),
      webBaseUrl: c.BZ_WEB_BASE_URL,
      allowedOrigins: c.BZ_ALLOWED_ORIGINS,
    },
  });
  // env 공개키가 RSA 공개키가 아니면 저장소의 공개키로 대신한다. 잘못 넣은 값이 비밀일 수 있어 길이만 남긴다
  if (c.BZ_CODEF_PUBLIC_KEY && !envPk)
    app.log.warn(
      { codefPublicKey: { length: c.BZ_CODEF_PUBLIC_KEY.length } },
      'CODEF 공개키(BZ_CODEF_PUBLIC_KEY)가 RSA 공개키가 아니어서 저장소의 공개키를 쓴다',
    );
  await app.ready();
  const stopReminders = push ? startReminderLoop(store.db, push, app.log) : () => {};
  return {
    app,
    async close() {
      stopReminders();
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
