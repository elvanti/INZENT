// admin-api 설정. 잘못되면 시작하지 않고, 오류에는 변수 이름과 이유만 쓴다(값 출력 금지).
// 사용자 API 와 키를 나눈다(JWT·TOTP 키 모두 admin-api 전용 비밀 파일). 한쪽이 새도 다른 쪽에 못 들어간다.
// 경로 접두사(/internal-api 등)는 모른다 — 앞단 nginx 가 떼고 넘긴다. 나중에 서브도메인으로 옮겨도 이 앱은 그대로다.
import { readSecretFiles } from '@inzent/server-core';
import { z } from 'zod';

export const SECRET_KEYS = [
  'BZ_ADMIN_DB_URL',
  'BZ_ADMIN_JWT_SECRET',
  'BZ_ADMIN_TOTP_KEY',
  'BZ_FORMS_S3_ACCESS_KEY_ID',
  'BZ_FORMS_S3_SECRET_ACCESS_KEY',
] as const;

const key32 = z
  .string()
  .transform((s) => Buffer.from(s, 'base64url'))
  .refine((b) => b.length === 32, '32바이트 base64url 이어야 한다');

const Env = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(8081),
    HOST: z.string().default('127.0.0.1'),
    BZ_ADMIN_DB_URL: z.string().min(1),
    /** 앞단 nginx 대역(쉼표 구분). 이 대역에서 온 X-Forwarded-For 만 믿는다(속도 제한·활동 기록의 IP) */
    BZ_TRUST_PROXY_CIDRS: z
      .string()
      .optional()
      .transform((s) =>
        (s ?? '')
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    BZ_ADMIN_JWT_SECRET: key32,
    BZ_ADMIN_TOTP_KEY: key32,
    /** 브라우저 출처 하나(내부 도구 Vercel 주소). 정확히 일치할 때만 CORS 허용 */
    BZ_ADMIN_ALLOWED_ORIGIN: z.url().refine((u) => new URL(u).origin === u, '출처(scheme://host[:port])만 쓴다'),
    BZ_FORMS_S3_BUCKET: z.string().min(1).optional(),
    BZ_FORMS_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    BZ_FORMS_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    BZ_S3_ENDPOINT: z.url().optional(),
    BZ_S3_REGION: z.string().default('auto'),
    BZ_S3_FORCE_PATH_STYLE: z.enum(['0', '1']).default('0'),
    /** 개발용: 버킷 대신 로컬 PDF 폴더 */
    BZ_FORMS_DIR: z.string().min(1).optional(),
  })
  .superRefine((e, ctx) => {
    if (!!e.BZ_FORMS_S3_ACCESS_KEY_ID !== !!e.BZ_FORMS_S3_SECRET_ACCESS_KEY)
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_FORMS_S3_ACCESS_KEY_ID'],
        message: '양식 버킷 키는 둘 다 주거나 둘 다 빼야 한다',
      });
    if (e.BZ_FORMS_S3_BUCKET && !e.BZ_FORMS_S3_ACCESS_KEY_ID)
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_FORMS_S3_ACCESS_KEY_ID'],
        message: '양식 버킷을 쓰면 키(읽기·쓰기)가 필요하다',
      });
    if (e.BZ_ADMIN_JWT_SECRET.equals(e.BZ_ADMIN_TOTP_KEY))
      ctx.addIssue({ code: 'custom', path: ['BZ_ADMIN_TOTP_KEY'], message: 'BZ_ADMIN_JWT_SECRET 과 달라야 한다' });
  });
export type Config = z.output<typeof Env>;

export class ConfigError extends Error {
  override name = 'ConfigError';
}

export function loadConfig(raw: NodeJS.ProcessEnv, warn: (m: string) => void = () => undefined): Config {
  const env = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
  const files = readSecretFiles(env, SECRET_KEYS);
  files.warnings.forEach(warn);
  if (files.issues.length) throw new ConfigError(files.issues.join('; '));
  const r = Env.safeParse(files.env);
  if (!r.success) throw new ConfigError(r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
}
