// R52-S1: BZ_ENV=staging(공개 스테이징)은 production 과 같은 가드를 쓴다. 예외는 loopback mailpit 의 TLS 없음·자격 생략 둘뿐이다
// (jobs 의 --publish-drafts 는 back/jobs/test/cli.test.ts). 가드가 하나라도 staging 에서 꺼지면(dev 예외가 열리면) 이 테스트가 실패한다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LogMailer } from '../src/adapters/mailer/log';
import { isProdLike, loadConfig } from '../src/config';

const key = (n: number) => Buffer.alloc(32, n).toString('base64url');
/** 운영형 모드에서 통과하는 최소 설정(실제 SMTP·S3) */
const ok = {
  BZ_JWT_SECRET: key(1),
  BZ_PEPPER: key(2),
  BZ_TOTP_KEY: key(3),
  BZ_DEVICE_CODE_PEPPER: key(4),
  BZ_KEK_PROVIDER: 'aws-kms',
  BZ_KMS_KEY_ID: 'arn:aws:kms:ap-northeast-2:000000000000:key/test',
  BZ_WEB_BASE_URL: 'https://app.example.com',
  BZ_ALLOWED_ORIGINS: 'https://app.example.com',
  BZ_TRUST_PROXY_CIDRS: '172.31.250.10/32',
  BZ_DB_URL_APP: 'postgres://bz_app@db/bz',
  BZ_DB_URL_CRYPTO: 'postgres://bz_crypto@db/bz',
  BZ_OBJECT_STORE: 's3',
  BZ_S3_BUCKET: 'bz-files',
  BZ_MAILER: 'smtp',
  BZ_SMTP_HOST: 'email-smtp.ap-northeast-2.amazonaws.com',
  BZ_SMTP_USER: 'u',
  BZ_SMTP_PASSWORD: 'p',
  BZ_MAIL_FROM: 'no-reply@example.com',
};
const mailpit = { BZ_SMTP_HOST: '127.0.0.1', BZ_SMTP_PORT: '1025', BZ_SMTP_REQUIRE_TLS: '0', BZ_SMTP_USER: undefined, BZ_SMTP_PASSWORD: undefined };
const errorOf = (env: Record<string, string | undefined>) => {
  try {
    loadConfig(env, { warn: () => {} });
    return '';
  } catch (e) {
    return String(e);
  }
};

/** production 가드 하나하나: [이름, 위반 설정, 오류에 나올 변수]. 새 가드를 넣으면 여기에도 넣는다 */
const GUARDS: [string, Record<string, string | undefined>, string][] = [
  ['PGlite 금지', { BZ_DEV_PGLITE: '1' }, 'BZ_DEV_PGLITE'],
  ['개발 시드 금지', { BZ_DEV_PGLITE: '1', BZ_DEV_SEED: '1' }, 'BZ_DEV_SEED'],
  ['fs 저장소 금지', { BZ_OBJECT_STORE: 'fs' }, 'BZ_OBJECT_STORE'],
  ['bz_app URL 필수', { BZ_DB_URL_APP: undefined }, 'BZ_DB_URL_APP'],
  ['bz_crypto URL 필수', { BZ_DB_URL_CRYPTO: undefined }, 'BZ_DB_URL_APP'],
  ['기기 코드 페퍼 필수', { BZ_DEVICE_CODE_PEPPER: undefined }, 'BZ_DEVICE_CODE_PEPPER'],
  ['KEK 공급자 필수(SE-06)', { BZ_KEK_PROVIDER: undefined, BZ_KMS_KEY_ID: undefined }, 'BZ_KEK_PROVIDER'],
  ['log 메일러 금지', { BZ_MAILER: 'log' }, 'BZ_MAILER'],
  ['메일러 미지정 금지', { BZ_MAILER: undefined }, 'BZ_MAILER'],
  ['원격 SMTP 자격 필수', { BZ_SMTP_USER: undefined, BZ_SMTP_PASSWORD: undefined }, 'BZ_SMTP_USER'],
  ['원격 SMTP TLS 끄기 금지', { BZ_SMTP_REQUIRE_TLS: '0' }, 'BZ_SMTP_REQUIRE_TLS'],
  ['https Origin 만', { BZ_ALLOWED_ORIGINS: 'http://app.example.com' }, 'BZ_ALLOWED_ORIGINS'],
  ['신뢰 프록시 필수', { BZ_TRUST_PROXY_CIDRS: undefined }, 'BZ_TRUST_PROXY_CIDRS'],
  ['api 마이그레이터 URL 거부', { BZ_DB_URL_MIGRATOR: 'postgres://bz_migrator@db/bz' }, 'BZ_DB_URL_MIGRATOR'],
];

describe('BZ_ENV=staging(R52-S1)', () => {
  it('운영형 최소 설정은 production·staging 모두 통과한다(아래 위반 판정의 기준)', () => {
    expect(errorOf({ ...ok, BZ_ENV: 'production' })).toBe('');
    expect(errorOf({ ...ok, BZ_ENV: 'staging' })).toBe('');
  });

  it.each(GUARDS)('%s: production·staging 모두 거부, development 는 이 가드가 없다', (_n, bad, path) => {
    for (const mode of ['production', 'staging'])
      expect(errorOf({ ...ok, ...bad, BZ_ENV: mode }), mode).toContain(path);
    expect(isProdLike('development')).toBe(false);
  });

  it('예외 ①② loopback mailpit: staging 만 TLS 없음·자격 생략 허용, production 은 그대로 거부', () => {
    expect(errorOf({ ...ok, ...mailpit, BZ_ENV: 'staging' })).toBe('');
    for (const host of ['localhost', '::1']) expect(errorOf({ ...ok, ...mailpit, BZ_SMTP_HOST: host, BZ_ENV: 'staging' })).toBe('');
    const prod = errorOf({ ...ok, ...mailpit, BZ_ENV: 'production' });
    expect(prod).toContain('BZ_SMTP_REQUIRE_TLS');
    expect(prod).toContain('BZ_SMTP_USER');
    // 예외는 loopback 에만: 같은 망의 다른 컨테이너(mailpit 서비스 이름)는 staging 에서도 거부
    const remote = errorOf({ ...ok, ...mailpit, BZ_SMTP_HOST: 'mailpit', BZ_ENV: 'staging' });
    expect(remote).toContain('BZ_SMTP_REQUIRE_TLS');
    expect(remote).toContain('BZ_SMTP_USER');
  });

  it('예외 ③ 로컬 마스터키 KEK(D-060 K1·M2): staging 만 허용, production 은 local·로컬 키 동봉 모두 기동 거부', () => {
    const local = { BZ_KEK_PROVIDER: 'local', BZ_KEK_LOCAL_KEY: key(9) };
    expect(errorOf({ ...ok, ...local, BZ_ENV: 'staging' })).toBe('');
    expect(errorOf({ ...ok, ...local, BZ_ENV: 'production' })).toContain('BZ_KEK_PROVIDER');
    const kms = { BZ_KEK_PROVIDER: 'aws-kms', BZ_KMS_KEY_ID: 'arn:aws:kms:ap-northeast-2:111:key/k' };
    expect(errorOf({ ...ok, ...kms, BZ_ENV: 'production' })).toBe('');
    expect(errorOf({ ...ok, ...kms, BZ_KEK_LOCAL_KEY: key(9), BZ_ENV: 'production' })).toContain('BZ_KEK_PROVIDER');
    expect(errorOf({ ...ok, ...local, BZ_ENV: 'production' })).not.toContain(key(9));
  });

  it('알 수 없는 BZ_ENV(오타)는 비운영으로 새지 않고 시작 거부', () => {
    for (const mode of ['prod', 'Staging', 'stage']) expect(errorOf({ ...ok, BZ_ENV: mode }), mode).toContain('BZ_ENV');
  });

  it('LogMailer 는 development·test 에서만 만들어진다(staging·production·오타 거부)', () => {
    for (const env of ['development', 'test']) expect(() => new LogMailer(env, () => {})).not.toThrow();
    for (const env of ['staging', 'production', 'prod', '']) expect(() => new LogMailer(env, () => {}), env).toThrow(/개발·테스트/);
  });

  it("가드 판정은 isProdLike 하나: src 에서 'production' 문자열 비교는 config.ts 밖에 없다", () => {
    const src = join(__dirname, '../src');
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const hits = walk(src)
      .filter((f) => f.endsWith('.ts') && !f.replaceAll('\\', '/').endsWith('/config.ts'))
      .filter((f) => /[=!]==\s*'production'|'production'\s*[=!]==/.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
    const cfg = readFileSync(join(src, 'config.ts'), 'utf8');
    // config.ts 안의 직접 비교는 isProdLike 정의 한 곳뿐
    expect(cfg.match(/[=!]==\s*'production'/g)).toHaveLength(1);
  });
});

// 스테이징 첫 기동 결함: compose 의 `${X:-}` 는 값이 없으면 빈 문자열을 넘긴다. 빈 문자열은 "없음"으로 본다(withoutEmpty)
describe('compose 가 넘기는 빈 문자열 env', () => {
  /** compose.yml + compose.staging.yml 의 api environment 를 빈 .env 로 보간한 모양(비밀은 값으로 대신) */
  const composeApi = {
    ...ok,
    ...mailpit,
    BZ_ENV: 'staging',
    BZ_LOG_LEVEL: 'info',
    BZ_S3_ENDPOINT: '',
    BZ_SMTP_USER: '',
    BZ_SMTP_SECURE: '0',
    BZ_MAIL_FROM: 'bozone staging <no-reply@bozone.subpa.kr>',
  };
  it('빈 선택 값(BZ_SMTP_USER·BZ_S3_ENDPOINT 등)은 없음으로 보고 통과한다', () => {
    expect(errorOf(composeApi)).toBe('');
    expect(errorOf({ ...ok, BZ_ENV: 'production', BZ_S3_ENDPOINT: '', BZ_SMTP_SECURE: '', BZ_DEV_PGLITE: '' })).toBe('');
    expect(loadConfig(composeApi, { warn: () => {} }).BZ_SMTP_USER).toBeUndefined();
  });
  it('필수 값이 빈 문자열이면 없음과 같이 "필수" 오류', () => {
    expect(errorOf({ ...composeApi, BZ_DB_URL_APP: '' })).toContain('BZ_DB_URL_APP');
    expect(errorOf({ ...composeApi, BZ_JWT_SECRET: '' })).toContain('BZ_JWT_SECRET');
    expect(errorOf({ ...composeApi, BZ_TRUST_PROXY_CIDRS: '' })).toContain('BZ_TRUST_PROXY_CIDRS: 운영은 필수');
    expect(errorOf({ ...composeApi, BZ_SMTP_HOST: '' })).toContain('BZ_SMTP_HOST');
  });
});

describe('운영 계열의 http 주소', () => {
  it.each(['production', 'staging'])('%s: BZ_WEB_BASE_URL 은 https 만, BZ_S3_ENDPOINT 의 http 는 loopback·seaweedfs 만', (env) => {
    expect(errorOf({ ...ok, BZ_ENV: env, BZ_WEB_BASE_URL: 'http://app.example.com' })).toContain('BZ_WEB_BASE_URL');
    expect(errorOf({ ...ok, BZ_ENV: env, BZ_S3_ENDPOINT: 'http://s3.example.com' })).toContain('BZ_S3_ENDPOINT');
    expect(errorOf({ ...ok, BZ_ENV: env, BZ_S3_ENDPOINT: 'http://seaweedfs:8333' })).toBe('');
    expect(errorOf({ ...ok, BZ_ENV: env, BZ_S3_ENDPOINT: 'https://s3.example.com' })).toBe('');
  });
});
