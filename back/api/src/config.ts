// 서버 설정(환경 변수). 잘못되면 시작 전에 멈춘다(fail fast). 비밀 값은 env.md·시크릿 저장소로만 주입하고 커밋하지 않는다.
import { statSync } from 'node:fs';
import { z } from 'zod';

const b64Key = (min: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+={0,2}$/)
    .transform((s) => Buffer.from(s, 'base64url'))
    .refine((b) => b.length >= min, `${min}바이트 이상(base64url)`);

/** 디렉터리가 있으면 true. 없거나 파일이면 false. */
export function isDir(p: string): boolean {
  try {
    return statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** 실행 시 읽는 디렉터리(번들 실행에서는 주입 필수, R40). 지정했는데 없으면 시작 전에 "경로 없음"으로 멈춘다. */
const dirPath = z.string().min(1).refine(isDir, '경로 없음(디렉터리여야 함)').optional();

const Env = z
  .object({
    BZ_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    HOST: z.string().default('127.0.0.1'),
    BZ_LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
    /** bz_app으로 로그인하는 접속 URL(운영 필수) */
    BZ_DB_URL_APP: z.string().url().optional(),
    /** bz_crypto로 로그인하는 접속 URL(운영 필수, 민감 경로 전용 풀 — 경계 R9) */
    BZ_DB_URL_CRYPTO: z.string().url().optional(),
    /** 개발 전용: 인메모리 PGlite에 마이그레이션을 적용해 띄운다(로컬 PostgreSQL 없이) */
    BZ_DEV_PGLITE: z.enum(['0', '1']).default('0'),
    /** 개발 전용(PGlite일 때만): data/ 청구 양식을 게시본으로, '(개발용)' 가짜 보험사를 넣어 화면 흐름을 끝까지 돌려 볼 수 있게 */
    BZ_DEV_SEED: z.enum(['0', '1']).default('0'),
    BZ_JWT_SECRET: b64Key(32),
    BZ_PEPPER: b64Key(32),
    /** 기기 등록 6자리 코드 HMAC 페퍼(D-053 T1-1, 운영 필수). 개발·테스트에서 비우면 BZ_PEPPER에서 파생한다 */
    BZ_DEVICE_CODE_PEPPER: b64Key(32).optional(),
    /** TOTP 시크릿 봉투 키(LocalKeyProvider, 정확히 32바이트). 운영 KMS 어댑터 전까지 */
    BZ_TOTP_KEY: b64Key(32).refine((b) => b.length === 32, '정확히 32바이트'),
    BZ_TOTP_KMS_VERSION: z.coerce.number().int().min(1).default(1),
    BZ_WEB_BASE_URL: z.string().url(),
    BZ_ALLOWED_ORIGINS: z.string().transform((s) =>
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
    /** 파일 저장소(D-047). fs 는 개발·베타 전용이고 운영(BZ_ENV=production)에서는 시작을 거부한다 */
    BZ_OBJECT_STORE: z.enum(['fs', 's3']).default('fs'),
    /** fs: 암호문 파일 저장 폴더 */
    BZ_OBJECT_DIR: z.string().default('.data/objects'),
    /** s3: 버킷(필수), 리전, 엔드포인트(MinIO 등 S3 호환일 때), path-style 주소(MinIO=1) */
    BZ_S3_BUCKET: z.string().min(1).optional(),
    BZ_S3_REGION: z.string().min(1).default('ap-northeast-2'),
    BZ_S3_ENDPOINT: z.string().url().optional(),
    BZ_S3_FORCE_PATH_STYLE: z.enum(['0', '1']).default('0'),
    /** s3 자격 증명. 둘 다 없으면 SDK 기본 체인(인스턴스 역할 등). 비밀 파일 주입은 R43 */
    BZ_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    BZ_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** 마이그레이션 SQL 디렉터리(개발 PGlite 경로가 읽음). 없으면 @bozone/db 기본값(소스 실행 기준) */
    BZ_MIGRATIONS_DIR: dirPath,
    /** data/ 디렉터리(개발 시드가 claim-templates 를 읽음). 없으면 소스 실행 기준 저장소 루트의 data/ */
    BZ_DATA_DIR: dirPath,
    /** 메일 어댑터(D-048). log: 개발 전용(본문·링크 토큰을 콘솔에 찍으므로 운영 금지), smtp: 운영(SES SMTP)·로컬 mailpit */
    BZ_MAILER: z.enum(['log', 'smtp']).optional(),
    BZ_SMTP_HOST: z.string().min(1).optional(),
    BZ_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    /** 1: 연결부터 TLS(465). 0: STARTTLS(587). 운영에서 0 이면 STARTTLS 를 강제한다 */
    BZ_SMTP_SECURE: z.enum(['0', '1']).default('0'),
    BZ_SMTP_USER: z.string().min(1).optional(),
    BZ_SMTP_PASSWORD: z.string().min(1).optional(),
    /** 보내는 주소. 'bozone <no-reply@example.com>' 또는 주소만 */
    BZ_MAIL_FROM: z
      .string()
      .regex(/^[^\r\n]+@[^\r\n]+$/, '메일 주소 형식')
      .optional(),
  })
  .superRefine((e, ctx) => {
    if (e.BZ_ENV === 'production') {
      if (e.BZ_DEV_PGLITE === '1')
        ctx.addIssue({ code: 'custom', path: ['BZ_DEV_PGLITE'], message: '운영에서 PGlite 금지' });
      if (e.BZ_DEV_SEED === '1')
        ctx.addIssue({ code: 'custom', path: ['BZ_DEV_SEED'], message: '운영에서 개발 시드 금지' });
      if (e.BZ_OBJECT_STORE === 'fs')
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_OBJECT_STORE'],
          message: '운영에서 fs 파일 저장소 금지(베타 전용, D-047) — s3 를 쓴다',
        });
      if (!e.BZ_DB_URL_APP || !e.BZ_DB_URL_CRYPTO)
        ctx.addIssue({ code: 'custom', path: ['BZ_DB_URL_APP'], message: '운영은 bz_app·bz_crypto 접속 URL 필수' });
      if (!e.BZ_DEVICE_CODE_PEPPER)
        ctx.addIssue({ code: 'custom', path: ['BZ_DEVICE_CODE_PEPPER'], message: '운영은 기기 등록 코드 페퍼 필수' });
      if (e.BZ_MAILER === 'log')
        ctx.addIssue({ code: 'custom', path: ['BZ_MAILER'], message: '운영에서 log 메일러 금지(토큰이 로그에 남음)' });
      if (!e.BZ_MAILER) ctx.addIssue({ code: 'custom', path: ['BZ_MAILER'], message: '운영은 BZ_MAILER=smtp 필수' });
      // 운영 SMTP 는 자격 증명 필수(SES SMTP). TLS 는 SmtpMailer 생성 시 강제한다(secure 또는 requireTLS).
      if (e.BZ_MAILER === 'smtp' && !(e.BZ_SMTP_USER && e.BZ_SMTP_PASSWORD))
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_SMTP_USER'],
          message: '운영 SMTP 는 BZ_SMTP_USER·BZ_SMTP_PASSWORD 필수',
        });
      for (const o of e.BZ_ALLOWED_ORIGINS)
        if (!o.startsWith('https://'))
          ctx.addIssue({ code: 'custom', path: ['BZ_ALLOWED_ORIGINS'], message: `https만: ${o}` });
    }
    if (e.BZ_MAILER === 'smtp') {
      if (!e.BZ_SMTP_HOST)
        ctx.addIssue({ code: 'custom', path: ['BZ_SMTP_HOST'], message: 'smtp 메일러는 호스트 필수' });
      if (!e.BZ_MAIL_FROM)
        ctx.addIssue({ code: 'custom', path: ['BZ_MAIL_FROM'], message: 'smtp 메일러는 보내는 주소 필수' });
      if (!e.BZ_SMTP_USER !== !e.BZ_SMTP_PASSWORD)
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_SMTP_USER'],
          message: 'BZ_SMTP_USER·BZ_SMTP_PASSWORD 는 둘 다 주거나 둘 다 비운다',
        });
    }
    if (e.BZ_OBJECT_STORE === 's3') {
      if (!e.BZ_S3_BUCKET) ctx.addIssue({ code: 'custom', path: ['BZ_S3_BUCKET'], message: 's3 저장소는 버킷 필수' });
      if (!e.BZ_S3_ACCESS_KEY_ID !== !e.BZ_S3_SECRET_ACCESS_KEY)
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_S3_ACCESS_KEY_ID'],
          message: 'BZ_S3_ACCESS_KEY_ID·BZ_S3_SECRET_ACCESS_KEY 는 둘 다 주거나 둘 다 비운다',
        });
    }
    if (e.BZ_DEV_SEED === '1' && e.BZ_DEV_PGLITE !== '1')
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_DEV_SEED'],
        message: '개발 시드는 인메모리 PGlite(BZ_DEV_PGLITE=1)에서만',
      });
    if (e.BZ_ENV !== 'production' && e.BZ_DEV_PGLITE !== '1' && !e.BZ_DB_URL_APP) {
      ctx.addIssue({ code: 'custom', path: ['BZ_DB_URL_APP'], message: 'BZ_DB_URL_APP 또는 BZ_DEV_PGLITE=1' });
    }
  });

export type Config = z.infer<typeof Env>;

/** 오류는 변수 이름과 이유만(값은 출력하지 않는다 — 비밀이 섞일 수 있음) */
export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const r = Env.safeParse(env);
  if (!r.success)
    throw new Error(`설정 오류: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  return r.data;
}
