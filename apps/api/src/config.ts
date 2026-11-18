// 서버 설정(환경 변수). 잘못되면 시작 전에 멈춘다(fail fast). 비밀 값은 env.md·시크릿 저장소로만 주입하고 커밋하지 않는다.
import { z } from 'zod';

const b64Key = (min: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+={0,2}$/)
    .transform((s) => Buffer.from(s, 'base64url'))
    .refine((b) => b.length >= min, `${min}바이트 이상(base64url)`);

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
    /** 암호문 파일 저장 폴더(개발용 파일 저장소). 운영은 S3/MinIO 어댑터(TASK-090) */
    BZ_OBJECT_DIR: z.string().default('.data/objects'),
    /** 메일 어댑터. 벤더(SES/Resend) 미결 — 지금은 개발용 log만(재설정 링크가 로그에 남으므로 운영 금지) */
    BZ_MAILER: z.enum(['log']).optional(),
  })
  .superRefine((e, ctx) => {
    if (e.BZ_ENV === 'production') {
      if (e.BZ_DEV_PGLITE === '1')
        ctx.addIssue({ code: 'custom', path: ['BZ_DEV_PGLITE'], message: '운영에서 PGlite 금지' });
      if (e.BZ_DEV_SEED === '1')
        ctx.addIssue({ code: 'custom', path: ['BZ_DEV_SEED'], message: '운영에서 개발 시드 금지' });
      if (!e.BZ_DB_URL_APP || !e.BZ_DB_URL_CRYPTO)
        ctx.addIssue({ code: 'custom', path: ['BZ_DB_URL_APP'], message: '운영은 bz_app·bz_crypto 접속 URL 필수' });
      if (e.BZ_MAILER === 'log')
        ctx.addIssue({ code: 'custom', path: ['BZ_MAILER'], message: '운영에서 log 메일러 금지(토큰이 로그에 남음)' });
      if (!e.BZ_MAILER)
        ctx.addIssue({ code: 'custom', path: ['BZ_MAILER'], message: '운영 메일 어댑터가 아직 없다(벤더 미결)' });
      for (const o of e.BZ_ALLOWED_ORIGINS)
        if (!o.startsWith('https://'))
          ctx.addIssue({ code: 'custom', path: ['BZ_ALLOWED_ORIGINS'], message: `https만: ${o}` });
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
