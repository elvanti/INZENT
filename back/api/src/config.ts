// 서버 설정(환경 변수). 잘못되면 시작 전에 멈춘다(fail fast). 비밀 값은 env.md·시크릿 저장소로만 주입하고 커밋하지 않는다.
import { statSync } from 'node:fs';
import { readSecretFiles } from '@yuzu/server-core';
import { BlockList, isIP } from 'node:net';
import { z } from 'zod';
import { parseApplePrivateKey } from './adapters/oauth/providers.js';

const b64Key = (min: number) =>
  z
    .string()
    .regex(/^[A-Za-z0-9_-]+={0,2}$/)
    .transform((s) => Buffer.from(s, 'base64url'))
    .refine((b) => b.length >= min, `${min}바이트 이상(base64url)`);

// 신뢰 프록시로 받아 줄 대역(R45 P4): 사설·루프백·링크로컬. 공인 대역은 BZ_TRUST_PROXY_ALLOW_PUBLIC=1 로만 연다
const PRIVATE_V4 = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '127.0.0.0/8', '169.254.0.0/16'];
const PRIVATE_V6 = ['fc00::/7', '::1/128', 'fe80::/10'];
const MIN_PREFIX = { 4: 8, 6: 32 } as const;

function parseCidr(s: string): { addr: string; v: 4 | 6; n: number } | null {
  const m = /^([^/]+)\/(\d{1,3})$/.exec(s);
  if (!m) return null;
  const v = isIP(m[1]!);
  const n = Number(m[2]);
  if ((v === 4 && n <= 32) || (v === 6 && n <= 128)) return { addr: m[1]!, v, n };
  return null;
}
/** CIDR 이 사설·루프백·링크로컬 대역 안에 들어가는가(네트워크 주소가 그 안이고 접두 길이가 그 대역 이상) */
function isPrivateCidr(s: string): boolean {
  const c = parseCidr(s);
  if (!c) return false;
  return (c.v === 4 ? PRIVATE_V4 : PRIVATE_V6).some((r) => {
    const [ra, rn] = r.split('/') as [string, string];
    if (c.n < Number(rn)) return false;
    const bl = new BlockList();
    bl.addSubnet(ra, Number(rn), c.v === 4 ? 'ipv4' : 'ipv6');
    return bl.check(c.addr, c.v === 4 ? 'ipv4' : 'ipv6');
  });
}
/** 신뢰 프록시 CIDR 하나의 문제(없으면 null). 접두 하한(IPv4 /8, IPv6 /32)은 0.0.0.0/0·::/0 같은 전체 신뢰를 막는다 */
function trustCidrProblem(s: string, allowPublic: boolean): string | null {
  const c = parseCidr(s);
  if (!c) return `${s}: CIDR 이 아니다(예: 172.30.0.0/24, fd00::/64)`;
  if (c.n < MIN_PREFIX[c.v]) return `${s}: 너무 넓다(IPv4 /${MIN_PREFIX[4]} 이상, IPv6 /${MIN_PREFIX[6]} 이상)`;
  if (!allowPublic && !isPrivateCidr(s))
    return `${s}: 사설·루프백·링크로컬 대역만 받는다(공인 대역은 BZ_TRUST_PROXY_ALLOW_PUBLIC=1)`;
  return null;
}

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

/**
 * 실행 모드. staging(공개 스테이징, R52-S1)은 production 과 같은 가드를 쓴다. 예외는 `stagingMailException` 둘,
 * `stagingLocalKek`(로컬 마스터키 파일, D-060 K1), `couponTestChargeAllowed`(쿠폰 테스트 충전), jobs 의 `--publish-drafts` 뿐이다. 가드 판정은 반드시 isProdLike 로 한다('production' 직접 비교 금지, test/env-staging.test.ts 가 검사).
 */
const BZ_ENVS = ['development', 'staging', 'production', 'test'] as const;
export type BzEnv = (typeof BZ_ENVS)[number];
export function isProdLike(env: string | undefined): boolean {
  return env === 'production' || env === 'staging';
}
const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1', '[::1]'];
/** staging 예외(R52-S1 ①②): 같은 네트워크 이름공간의 loopback mailpit 에서만 TLS 없음·자격 생략을 허용한다. production 은 열지 않는다 */
function stagingMailException(env: BzEnv, host: string | undefined): boolean {
  return env === 'staging' && LOOPBACK_HOSTS.includes(host ?? '');
}

/** staging 예외(D-060 K1): 로컬 마스터키 파일 KEK 는 스테이징까지만. production 은 KMS 만(반박 M2) */
function stagingLocalKek(env: BzEnv): boolean {
  return env === 'staging';
}

/** staging 예외: 쿠폰 테스트 충전(결제 없이 내 몫 채우기, 2026-12-12 사용자 결정). 결제가 생기기 전 시험용이라 production 은 열지 않는다 */
export function couponTestChargeAllowed(env: string | undefined): boolean {
  return env === 'development' || env === 'test' || env === 'staging';
}

const Env = z
  .object({
    BZ_ENV: z.enum(BZ_ENVS).default('development'),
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
    /** 1~100(101 이상은 테넌트 KEK 버전 자리, jobs 와 같은 범위) */
    BZ_TOTP_KMS_VERSION: z.coerce.number().int().min(1).max(100).default(1),
    /**
     * 테넌트 DEK·색인 키의 KEK 공급자(D-060 ②, SE-03). local: 로컬·CI·스테이징의 마스터키 파일, aws-kms: 운영.
     * 운영 계열(staging·production)은 필수(SE-06, SE-03 M3). production 은 aws-kms 만, staging 은 local 도 허용(K1).
     * 개발·테스트에서 비우면 민감 값 쓰기·열람이 503 kek_unavailable 이다
     */
    BZ_KEK_PROVIDER: z.enum(['local', 'aws-kms']).optional(),
    /** 로컬 마스터키(정확히 32바이트, base64url). BZ_KEK_LOCAL_KEY_FILE 로 주입한다. DB 백업과 다른 곳에 둔다 */
    BZ_KEK_LOCAL_KEY: b64Key(32)
      .refine((b) => b.length === 32, '정확히 32바이트')
      .optional(),
    /** aws-kms: 대칭 KMS 키 ARN(또는 alias ARN) */
    BZ_KMS_KEY_ID: z.string().min(1).optional(),
    BZ_KMS_REGION: z.string().min(1).default('ap-northeast-2'),
    /** aws-kms 자격 증명(파일 주입, Lightsail 은 인스턴스 역할 없음). 둘 다 비우면 SDK 기본 체인 */
    BZ_KMS_ACCESS_KEY_ID: z.string().min(1).optional(),
    BZ_KMS_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    BZ_WEB_BASE_URL: z.string().url(),
    BZ_ALLOWED_ORIGINS: z.string().transform((s) =>
      s
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
    /**
     * X-Forwarded-For 를 믿을 프록시(nginx) 주소 대역(R45, refactor/plan-review.md H4). 쉼표로 구분한 CIDR(예: 172.30.0.0/24).
     * 비우거나 `none` 이면 XFF 를 전혀 믿지 않는다(req.ip = TCP 상대). 운영은 비우면 시작을 거부하고(모든 요청이 nginx IP 로 묶여
     * 속도 제한 키가 하나가 되므로, R45 P1), 프록시 없이 직접 노출할 때만 `none` 을 명시한다. 이 값 하나가 감사 체인·세션·재설정·대면 서명 증빙·속도 제한의 IP 를 정한다.
     * Fastify trustProxy 에 이 목록만 넘긴다(true·홉 수는 쓰지 않는다: 위조 XFF 가 불변 감사 체인에 들어갈 수 있다)
     */
    BZ_TRUST_PROXY_CIDRS: z
      .string()
      .default('')
      .transform((s) =>
        s.trim() === 'none'
          ? []
          : s
              .split(',')
              .map((x) => x.trim())
              .filter(Boolean),
      ),
    /** 1 이면 공인 대역 CIDR 도 신뢰 프록시로 받는다(프록시가 다른 호스트에 있을 때만, R45 P4) */
    BZ_TRUST_PROXY_ALLOW_PUBLIC: z.enum(['0', '1']).default('0'),
    /** 파일 저장소(D-047). fs 는 개발·베타 전용이고 운영(BZ_ENV=production)에서는 시작을 거부한다 */
    BZ_OBJECT_STORE: z.enum(['fs', 's3']).default('fs'),
    /** fs: 암호문 파일 저장 폴더 */
    BZ_OBJECT_DIR: z.string().default('.data/objects'),
    /** s3: 버킷(필수), 리전, 엔드포인트(MinIO 등 S3 호환일 때), path-style 주소(MinIO=1) */
    BZ_S3_BUCKET: z.string().min(1).optional(),
    BZ_S3_REGION: z.string().min(1).default('ap-northeast-2'),
    BZ_S3_ENDPOINT: z.string().url().optional(),
    BZ_S3_FORCE_PATH_STYLE: z.enum(['0', '1']).default('0'),
    /**
     * s3 자격 증명. 운영 기본은 비밀 파일 주입(BZ_S3_ACCESS_KEY_ID_FILE·BZ_S3_SECRET_ACCESS_KEY_FILE, R43):
     * Lightsail 인스턴스(D-044)에는 인스턴스 역할(IAM)이 없을 수 있다(R41-R3). 둘 다 비우면 SDK 기본 체인(AWS_* env·역할).
     */
    BZ_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    BZ_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    /** 마이그레이션 SQL 디렉터리(개발 PGlite 경로가 읽음). 없으면 @yuzu/db 기본값(소스 실행 기준) */
    BZ_MIGRATIONS_DIR: dirPath,
    /** data/ 디렉터리(개발 시드가 claim-templates 를 읽음). 없으면 소스 실행 기준 저장소 루트의 data/ */
    BZ_DATA_DIR: dirPath,
    /**
     * 보험사 원본 양식 PDF(제3자 공개 서식). 양식 배치의 sha256 과 같은 파일만 내준다. 둘 다 없으면 자체 서식으로만 청구서를 만든다.
     * BZ_FORMS_S3_BUCKET: 양식 전용 버킷(사용자 파일 버킷과 분리, 리전·엔드포인트는 BZ_S3_* 공용). api 키는 읽기 전용으로 발급한다.
     * BZ_FORMS_DIR: 개발용 폴더(버킷이 있으면 무시)
     */
    BZ_FORMS_S3_BUCKET: z.string().min(1).optional(),
    BZ_FORMS_S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    BZ_FORMS_S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    BZ_FORMS_DIR: dirPath,
    /**
     * 조직 팩스 설정(팝빌 비밀 키)을 감싸는 서버 키(KeyProvider 용도 fax_credential). 없으면 팩스 자동 전송·설정이 꺼진다.
     * jobs(fax:poll)도 같은 값을 받아야 결과를 확인한다. 바꾸면 저장된 조직 설정을 다시 입력해야 한다
     */
    BZ_FAX_CRED_KEY: b64Key(32)
      .refine((b) => b.length === 32, '정확히 32바이트')
      .optional(),
    /**
     * 코드에프(CODEF) 미청구 조회. 클라이언트 ID·비밀이 둘 다 있어야 켜진다. 없으면 조회 기능이 꺼진다.
     * RSA 공개키(base64 DER)는 선택: 없거나 읽히지 않으면 저장소의 계정 공개키(adapters/codef CODEF_PUBLIC_KEY)를 쓴다.
     * BZ_CODEF_ENV: demo(개발 서버, 기본)·prod
     */
    BZ_CODEF_CLIENT_ID: z.string().min(1).optional(),
    BZ_CODEF_CLIENT_SECRET: z.string().min(1).optional(),
    BZ_CODEF_PUBLIC_KEY: z.string().min(1).optional(),
    BZ_CODEF_ENV: z.enum(['demo', 'prod']).default('demo'),
    /**
     * 소셜 로그인(0089). 업체마다 클라이언트 ID·비밀을 둘 다 주면 그 업체 버튼이 켜진다. 업체 콘솔의 돌아올 주소(redirect URI)는
     * <BZ_WEB_BASE_URL>/auth/callback/<naver|kakao|google> 로 등록한다. 카카오는 콘솔에서 Client Secret 을 켜고 그 값을 준다
     */
    BZ_OAUTH_NAVER_CLIENT_ID: z.string().min(1).optional(),
    BZ_OAUTH_NAVER_CLIENT_SECRET: z.string().min(1).optional(),
    BZ_OAUTH_KAKAO_CLIENT_ID: z.string().min(1).optional(),
    BZ_OAUTH_KAKAO_CLIENT_SECRET: z.string().min(1).optional(),
    BZ_OAUTH_GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    BZ_OAUTH_GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    /**
     * Apple 로그인(0090). 넷 다 주거나 넷 다 비운다. CLIENT_ID 는 Services ID, PRIVATE_KEY 는 Sign in with Apple 키(.p8 PEM,
     * 한 줄이면 줄바꿈을 \\n 으로). 돌아올 주소(Return URL)는 <BZ_WEB_BASE_URL>/v1/auth/oauth/apple/callback 로 등록한다
     */
    BZ_OAUTH_APPLE_CLIENT_ID: z.string().min(1).optional(),
    BZ_OAUTH_APPLE_TEAM_ID: z.string().min(1).optional(),
    BZ_OAUTH_APPLE_KEY_ID: z.string().min(1).optional(),
    BZ_OAUTH_APPLE_PRIVATE_KEY: z
      .string()
      .min(1)
      .refine((v) => parseApplePrivateKey(v) !== null, 'P-256 개인 키(PKCS#8 PEM)')
      .optional(),
    /**
     * 상담 일정 알림(웹 푸시, 0080). VAPID 키 한 쌍(base64url, 공개 65바이트·비밀 32바이트)과 연락처(mailto: 또는 https:).
     * 셋 다 주거나 셋 다 비운다. 비우면 알림만 꺼진다. 키를 바꾸면 브라우저 구독이 모두 무효가 되어 다시 켜야 한다
     */
    BZ_WEB_PUSH_PUBLIC_KEY: b64Key(65)
      .refine((b) => b.length === 65 && b[0] === 4, 'P-256 공개키(65바이트, 04로 시작)')
      .optional(),
    BZ_WEB_PUSH_PRIVATE_KEY: b64Key(32)
      .refine((b) => b.length === 32, '정확히 32바이트')
      .optional(),
    BZ_WEB_PUSH_SUBJECT: z
      .string()
      .regex(/^(mailto:[^\s@]+@[^\s@]+|https:\/\/\S+)$/, 'mailto: 주소 또는 https: 주소')
      .optional(),
    /** 메일 어댑터(D-048). log: 개발 전용(본문·링크 토큰을 콘솔에 찍으므로 운영 금지), smtp: 운영(SES SMTP)·로컬 mailpit */
    BZ_MAILER: z.enum(['log', 'smtp']).optional(),
    BZ_SMTP_HOST: z.string().min(1).optional(),
    BZ_SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    /** 1: 연결부터 TLS(465). 0: STARTTLS(587). 운영에서 0 이면 STARTTLS 를 강제한다 */
    BZ_SMTP_SECURE: z.enum(['0', '1']).default('0'),
    /** 1(기본): STARTTLS 필수(SECURE=0 일 때). 0 은 개발의 loopback(mailpit)에서만 허용한다(R42-M2: 스테이징이 실제 SES 를 써도 낮아지지 않게) */
    BZ_SMTP_REQUIRE_TLS: z.enum(['0', '1']).default('1'),
    BZ_SMTP_USER: z.string().min(1).optional(),
    BZ_SMTP_PASSWORD: z.string().min(1).optional(),
    /** 보내는 주소. 'YUZU <no-reply@example.com>' 또는 주소만 */
    BZ_MAIL_FROM: z
      .string()
      .regex(/^[^\r\n]+@[^\r\n]+$/, '메일 주소 형식')
      .optional(),
  })
  .superRefine((e, ctx) => {
    if (isProdLike(e.BZ_ENV)) {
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
      if (
        e.BZ_MAILER === 'smtp' &&
        !(e.BZ_SMTP_USER && e.BZ_SMTP_PASSWORD) &&
        !stagingMailException(e.BZ_ENV, e.BZ_SMTP_HOST)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_SMTP_USER'],
          message: '운영 SMTP 는 BZ_SMTP_USER·BZ_SMTP_PASSWORD 필수',
        });
      if (!e.BZ_KEK_PROVIDER)
        ctx.addIssue({ code: 'custom', path: ['BZ_KEK_PROVIDER'], message: '운영은 KEK 공급자 필수(SE-06)' });
      // 반박 M2: 운영 KEK 는 KMS 만. 로컬 마스터키(비상 사본 포함)를 주면 기동하지 않는다(D-060 ④ "로컬 비상 사본은 두지 않는다")
      if ((e.BZ_KEK_PROVIDER === 'local' || e.BZ_KEK_LOCAL_KEY) && !stagingLocalKek(e.BZ_ENV))
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_KEK_PROVIDER'],
          message: '운영에서 로컬 마스터키 KEK 금지(D-060 M2) — aws-kms 를 쓰고 BZ_KEK_LOCAL_KEY 를 주지 않는다',
        });
      for (const o of e.BZ_ALLOWED_ORIGINS)
        if (!o.startsWith('https://'))
          ctx.addIssue({ code: 'custom', path: ['BZ_ALLOWED_ORIGINS'], message: `https만: ${o}` });
      // 재설정·초대·서명 링크가 이 주소로 나가고 토큰은 URL 조각(#)에 실린다 — http 면 경로 위 공격자가 페이지를 바꿔 토큰을 읽는다
      if (!e.BZ_WEB_BASE_URL.startsWith('https://'))
        ctx.addIssue({ code: 'custom', path: ['BZ_WEB_BASE_URL'], message: '운영은 https 만' });
      // S3 요청에는 접근 키 ID·서명 헤더·객체 키가 실린다. http 는 같은 호스트(loopback)·compose 내부 seaweedfs 만
      if (e.BZ_S3_ENDPOINT && !e.BZ_S3_ENDPOINT.startsWith('https://')) {
        const host = new URL(e.BZ_S3_ENDPOINT).hostname;
        if (![...LOOPBACK_HOSTS, 'seaweedfs'].includes(host))
          ctx.addIssue({
            code: 'custom',
            path: ['BZ_S3_ENDPOINT'],
            message: '운영은 https 만(같은 호스트·compose 내부 seaweedfs 제외)',
          });
      }
    }
    if (e.BZ_MAILER === 'smtp' && e.BZ_SMTP_REQUIRE_TLS === '0') {
      const loopback = LOOPBACK_HOSTS.includes(e.BZ_SMTP_HOST ?? '');
      const allowed = isProdLike(e.BZ_ENV) ? stagingMailException(e.BZ_ENV, e.BZ_SMTP_HOST) : loopback;
      if (!allowed)
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_SMTP_REQUIRE_TLS'],
          message: '0 은 개발·스테이징의 loopback 호스트(localhost·127.0.0.1·::1, mailpit)에서만 허용한다',
        });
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
    for (const c of e.BZ_TRUST_PROXY_CIDRS) {
      const problem = trustCidrProblem(c, e.BZ_TRUST_PROXY_ALLOW_PUBLIC === '1');
      if (problem) ctx.addIssue({ code: 'custom', path: ['BZ_TRUST_PROXY_CIDRS'], message: problem });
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
    if (e.BZ_FORMS_S3_BUCKET) {
      if (!e.BZ_FORMS_S3_ACCESS_KEY_ID !== !e.BZ_FORMS_S3_SECRET_ACCESS_KEY)
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_FORMS_S3_ACCESS_KEY_ID'],
          message: 'BZ_FORMS_S3_ACCESS_KEY_ID·BZ_FORMS_S3_SECRET_ACCESS_KEY 는 둘 다 주거나 둘 다 비운다',
        });
      // 양식 버킷은 사용자 파일(암호문) 버킷·키와 섞지 않는다 — 공개 서식 키가 새도 고객 파일에 닿지 않게
      if (e.BZ_OBJECT_STORE === 's3' && e.BZ_FORMS_S3_BUCKET === e.BZ_S3_BUCKET)
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_FORMS_S3_BUCKET'],
          message: '양식 버킷은 사용자 파일 버킷과 달라야 한다',
        });
      if (e.BZ_FORMS_S3_ACCESS_KEY_ID && e.BZ_FORMS_S3_ACCESS_KEY_ID === e.BZ_S3_ACCESS_KEY_ID)
        ctx.addIssue({
          code: 'custom',
          path: ['BZ_FORMS_S3_ACCESS_KEY_ID'],
          message: '양식 버킷은 사용자 파일 버킷과 다른 키(읽기 전용)를 쓴다',
        });
    }
    if (e.BZ_KEK_PROVIDER === 'local' && !e.BZ_KEK_LOCAL_KEY)
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_KEK_LOCAL_KEY'],
        message: 'local KEK 는 BZ_KEK_LOCAL_KEY(_FILE) 필수',
      });
    if (e.BZ_KEK_PROVIDER === 'aws-kms' && !e.BZ_KMS_KEY_ID)
      ctx.addIssue({ code: 'custom', path: ['BZ_KMS_KEY_ID'], message: 'aws-kms KEK 는 BZ_KMS_KEY_ID 필수' });
    if (!e.BZ_KMS_ACCESS_KEY_ID !== !e.BZ_KMS_SECRET_ACCESS_KEY)
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_KMS_ACCESS_KEY_ID'],
        message: 'BZ_KMS_ACCESS_KEY_ID·BZ_KMS_SECRET_ACCESS_KEY 는 둘 다 주거나 둘 다 비운다',
      });
    const push = [e.BZ_WEB_PUSH_PUBLIC_KEY, e.BZ_WEB_PUSH_PRIVATE_KEY, e.BZ_WEB_PUSH_SUBJECT].filter(Boolean).length;
    if (push !== 0 && push !== 3)
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_WEB_PUSH_PUBLIC_KEY'],
        message: 'BZ_WEB_PUSH_PUBLIC_KEY·BZ_WEB_PUSH_PRIVATE_KEY·BZ_WEB_PUSH_SUBJECT 는 셋 다 주거나 셋 다 비운다',
      });
    // 공개키는 저장소에 기본값이 있어 선택(덮어쓰기용). ID·비밀은 둘 다 있어야 켜진다
    if (!e.BZ_CODEF_CLIENT_ID !== !e.BZ_CODEF_CLIENT_SECRET || (e.BZ_CODEF_PUBLIC_KEY && !e.BZ_CODEF_CLIENT_ID))
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_CODEF_CLIENT_ID'],
        message:
          'BZ_CODEF_CLIENT_ID·BZ_CODEF_CLIENT_SECRET 는 둘 다 주거나 둘 다 비운다(BZ_CODEF_PUBLIC_KEY 는 그 둘과 함께만)',
      });
    for (const p of ['NAVER', 'KAKAO', 'GOOGLE'] as const)
      if (!e[`BZ_OAUTH_${p}_CLIENT_ID`] !== !e[`BZ_OAUTH_${p}_CLIENT_SECRET`])
        ctx.addIssue({
          code: 'custom',
          path: [`BZ_OAUTH_${p}_CLIENT_ID`],
          message: `BZ_OAUTH_${p}_CLIENT_ID·BZ_OAUTH_${p}_CLIENT_SECRET 는 둘 다 주거나 둘 다 비운다`,
        });
    const apple = [
      e.BZ_OAUTH_APPLE_CLIENT_ID,
      e.BZ_OAUTH_APPLE_TEAM_ID,
      e.BZ_OAUTH_APPLE_KEY_ID,
      e.BZ_OAUTH_APPLE_PRIVATE_KEY,
    ];
    if (apple.some(Boolean) && !apple.every(Boolean))
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_OAUTH_APPLE_CLIENT_ID'],
        message: 'BZ_OAUTH_APPLE_CLIENT_ID·TEAM_ID·KEY_ID·PRIVATE_KEY 는 넷 다 주거나 넷 다 비운다',
      });
    if (e.BZ_DEV_SEED === '1' && e.BZ_DEV_PGLITE !== '1')
      ctx.addIssue({
        code: 'custom',
        path: ['BZ_DEV_SEED'],
        message: '개발 시드는 인메모리 PGlite(BZ_DEV_PGLITE=1)에서만',
      });
    if (!isProdLike(e.BZ_ENV) && e.BZ_DEV_PGLITE !== '1' && !e.BZ_DB_URL_APP) {
      ctx.addIssue({ code: 'custom', path: ['BZ_DB_URL_APP'], message: 'BZ_DB_URL_APP 또는 BZ_DEV_PGLITE=1' });
    }
  });

export type Config = z.infer<typeof Env>;

/** 오류는 변수 이름과 이유만(값은 출력하지 않는다 — 비밀이 섞일 수 있음) */
/** 파일로도 받는 비밀(R43). `<이름>_FILE` 에 파일 경로를 준다(컨테이너 비밀 마운트). */
const SECRET_KEYS = [
  'BZ_JWT_SECRET',
  'BZ_PEPPER',
  'BZ_DEVICE_CODE_PEPPER',
  'BZ_TOTP_KEY',
  'BZ_DB_URL_APP',
  'BZ_DB_URL_CRYPTO',
  'BZ_SMTP_PASSWORD',
  'BZ_S3_ACCESS_KEY_ID',
  'BZ_S3_SECRET_ACCESS_KEY',
  'BZ_FORMS_S3_ACCESS_KEY_ID',
  'BZ_FORMS_S3_SECRET_ACCESS_KEY',
  'BZ_KEK_LOCAL_KEY',
  'BZ_KMS_ACCESS_KEY_ID',
  'BZ_KMS_SECRET_ACCESS_KEY',
  'BZ_FAX_CRED_KEY',
  'BZ_CODEF_CLIENT_ID',
  'BZ_CODEF_CLIENT_SECRET',
  'BZ_WEB_PUSH_PRIVATE_KEY',
  'BZ_OAUTH_NAVER_CLIENT_SECRET',
  'BZ_OAUTH_KAKAO_CLIENT_SECRET',
  'BZ_OAUTH_GOOGLE_CLIENT_SECRET',
  'BZ_OAUTH_APPLE_PRIVATE_KEY',
] as const;

/** api 가 읽는 env 이름 전부(스키마 + 비밀 `_FILE` + 거부용 마이그레이터). tooling/compose 검사가 compose env 키와 대조한다 */
export const ENV_KEYS: readonly string[] = [
  ...Object.keys(Env.shape),
  ...SECRET_KEYS.map((k) => `${k}_FILE`),
  'BZ_DB_URL_MIGRATOR',
  'BZ_DB_URL_MIGRATOR_FILE',
];

/**
 * 빈 문자열 env 는 "없음"으로 본다(스테이징 첫 기동 결함). compose 의 `${X:-}` 는 값이 없으면 빈 문자열을 넘기는데,
 * 그대로 두면 선택 값의 형식 검사(min(1) 등)가 거부한다. 파싱 전에 한 번만 걸러서 필드마다 따로 고치지 않는다.
 * 필수 값이 빈 문자열이면 없음과 같으므로 "필수" 오류가 난다.
 */
function withoutEmpty(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v !== ''));
}

/**
 * 오류는 변수 이름과 이유만(값은 출력하지 않는다 — 비밀이 섞일 수 있음). 경고(비밀 파일 권한 등)는 opts.warn 으로 보낸다.
 * 마이그레이터 URL(BZ_DB_URL_MIGRATOR)은 일회성 배포 작업 전용이다(R44-S1). api 에 주면 운영은 거부, 그 밖은 경고한다.
 */
export function loadConfig(source: NodeJS.ProcessEnv, opts: { warn?: (message: string) => void } = {}): Config {
  const env = withoutEmpty(source);
  const warn = opts.warn ?? ((m: string) => console.warn(`설정 경고: ${m}`));
  const files = readSecretFiles(env, SECRET_KEYS);
  const issues = [...files.issues];
  if (env.BZ_DB_URL_MIGRATOR || env.BZ_DB_URL_MIGRATOR_FILE) {
    const msg = '일회성 배포 작업(jobs migrate·bootstrap·seed:import) 전용이다(R44-S1)';
    if (isProdLike(env.BZ_ENV)) issues.push(`BZ_DB_URL_MIGRATOR: api 에 주지 않는다 — ${msg}`);
    else warn(`BZ_DB_URL_MIGRATOR: api 는 쓰지 않는다 — ${msg}`);
  }
  // 권한 경고는 실패해도 먼저 알린다(같이 고칠 수 있게)
  for (const w of files.warnings) warn(w);
  const r = Env.safeParse(files.env);
  if (!r.success) issues.push(...r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  // 운영은 신뢰 프록시를 반드시 정한다(R45 P1): 비어 있으면 nginx 뒤에서 모든 요청이 한 IP 로 묶여 속도 제한 키가 하나가 되고,
  // 정상 부하나 공격자 한 명이 모두를 429 로 막는다. 프록시 없이 직접 노출하는 구성만 'none' 을 명시한다
  // 원문이 아니라 해석 결과로 판정한다(', ,' 같은 값은 빈 목록이 되어 XFF 를 전혀 믿지 않게 된다). 'none' 만 빈 목록을 허용
  const trustRaw = (files.env.BZ_TRUST_PROXY_CIDRS ?? '').trim();
  if (isProdLike(env.BZ_ENV) && trustRaw !== 'none' && !trustRaw.split(',').some((x) => x.trim()))
    issues.push("BZ_TRUST_PROXY_CIDRS: 운영은 필수(nginx 의 compose 네트워크 CIDR). 프록시 없이 직접 노출하면 'none'");
  if (issues.length) throw new Error(`설정 오류: ${issues.join('; ')}`);
  return r.data!;
}
