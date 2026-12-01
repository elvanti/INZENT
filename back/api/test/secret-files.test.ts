// R43★: 비밀을 BZ_*_FILE(파일 경로)로 주입. R42-M2: SMTP TLS 는 BZ_SMTP_REQUIRE_TLS(기본 1), 0 은 개발 loopback 에서만.
// R44-S1: api 는 마이그레이터 URL 을 받지 않는다.
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { smtpOptions } from '../src/server';

const key = (n: number) => Buffer.alloc(32, n).toString('base64url');
const dir = mkdtempSync(join(tmpdir(), 'bz-secret-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
/** 0400 비밀 파일을 만들고 경로를 돌려준다 */
function secret(name: string, content: string, mode = 0o400): string {
  const p = join(dir, name);
  writeFileSync(p, content, { mode: 0o600 });
  chmodSync(p, mode);
  return p;
}
const web = { BZ_WEB_BASE_URL: 'https://app.example.com', BZ_ALLOWED_ORIGINS: 'https://app.example.com' };
const keys = { BZ_JWT_SECRET: key(1), BZ_PEPPER: key(2), BZ_TOTP_KEY: key(3) };
const dev = { ...web, ...keys, BZ_DEV_PGLITE: '1' };
const prod = {
  ...web,
  ...keys,
  BZ_ENV: 'production',
  BZ_TRUST_PROXY_CIDRS: '172.30.0.0/24', // R45: 비우면 운영 경고가 난다(이 테스트는 경고 0건을 본다)
  BZ_DEVICE_CODE_PEPPER: key(4),
  BZ_KEK_PROVIDER: 'aws-kms',
  BZ_KMS_KEY_ID: 'arn:aws:kms:ap-northeast-2:000000000000:key/test',
  BZ_DB_URL_APP: 'postgres://bz_app@db/bz',
  BZ_DB_URL_CRYPTO: 'postgres://bz_crypto@db/bz',
  BZ_OBJECT_STORE: 's3',
  BZ_S3_BUCKET: 'b',
  BZ_MAILER: 'smtp',
  BZ_SMTP_HOST: 'email-smtp.ap-northeast-2.amazonaws.com',
  BZ_SMTP_USER: 'AKIA',
  BZ_SMTP_PASSWORD: 'pw',
  BZ_MAIL_FROM: 'a@b.test',
};
const run = (env: Record<string, string | undefined>) => {
  const warnings: string[] = [];
  try {
    return { config: loadConfig(env, { warn: (w) => warnings.push(w) }), error: '', warnings };
  } catch (e) {
    return { config: undefined, error: String(e), warnings };
  }
};

describe('비밀 파일 주입(BZ_*_FILE, R43)', () => {
  it('모든 대상 비밀을 파일로 받는다(끝 줄바꿈은 뗀다)', () => {
    const {
      BZ_JWT_SECRET,
      BZ_PEPPER,
      BZ_DEVICE_CODE_PEPPER,
      BZ_TOTP_KEY,
      BZ_DB_URL_APP,
      BZ_DB_URL_CRYPTO,
      BZ_SMTP_PASSWORD,
      ...rest
    } = prod;
    void [BZ_JWT_SECRET, BZ_PEPPER, BZ_DEVICE_CODE_PEPPER, BZ_TOTP_KEY, BZ_DB_URL_APP, BZ_DB_URL_CRYPTO, BZ_SMTP_PASSWORD];
    const r = run({
      ...rest,
      BZ_JWT_SECRET_FILE: secret('jwt', `${key(1)}\n`),
      BZ_PEPPER_FILE: secret('pepper', `${key(2)}\r\n`),
      BZ_DEVICE_CODE_PEPPER_FILE: secret('device-pepper', `${key(4)}\n`),
      BZ_TOTP_KEY_FILE: secret('totp', `${key(3)}\n\n`),
      BZ_DB_URL_APP_FILE: secret('app-url', 'postgres://bz_app:pw@db/bz\n'),
      BZ_DB_URL_CRYPTO_FILE: secret('crypto-url', 'postgres://bz_crypto:pw@db/bz'),
      BZ_SMTP_PASSWORD_FILE: secret('smtp', 'smtp-pass\n'),
      BZ_S3_ACCESS_KEY_ID_FILE: secret('s3-id', 'AKIAEXAMPLE\n'),
      BZ_S3_SECRET_ACCESS_KEY_FILE: secret('s3-secret', 's3-secret-value\n'),
    });
    expect(r.error).toBe('');
    expect(r.warnings).toEqual([]);
    expect(r.config).toMatchObject({
      BZ_DB_URL_APP: 'postgres://bz_app:pw@db/bz',
      BZ_DB_URL_CRYPTO: 'postgres://bz_crypto:pw@db/bz',
      BZ_SMTP_PASSWORD: 'smtp-pass',
      BZ_S3_ACCESS_KEY_ID: 'AKIAEXAMPLE',
      BZ_S3_SECRET_ACCESS_KEY: 's3-secret-value',
    });
    expect(r.config!.BZ_JWT_SECRET).toEqual(Buffer.alloc(32, 1));
    expect(r.config!.BZ_PEPPER).toEqual(Buffer.alloc(32, 2));
    expect(r.config!.BZ_DEVICE_CODE_PEPPER).toEqual(Buffer.alloc(32, 4));
  });

  it('운영 필수 BZ_DEVICE_CODE_PEPPER 는 파일로 주입해도 같은 검사를 받는다(없음·짧음)', () => {
    const { BZ_DEVICE_CODE_PEPPER, ...noDevice } = prod;
    void BZ_DEVICE_CODE_PEPPER;
    expect(run(noDevice).error).toMatch(/BZ_DEVICE_CODE_PEPPER: 운영은 기기 등록 코드 페퍼 필수/);
    expect(run({ ...noDevice, BZ_DEVICE_CODE_PEPPER_FILE: secret('device-ok', key(4)) }).error).toBe('');
    const short = Buffer.alloc(8, 9).toString('base64url');
    const e = run({ ...noDevice, BZ_DEVICE_CODE_PEPPER_FILE: secret('device-short', `${short}\n`) }).error;
    expect(e).toMatch(/BZ_DEVICE_CODE_PEPPER: 32바이트 이상/);
    expect(e).not.toContain(short);
  });

  it('같은 변수를 env 와 파일로 동시에 주면 거부한다', () => {
    const r = run({ ...dev, BZ_JWT_SECRET_FILE: secret('jwt-dup', key(1)) });
    expect(r.error).toMatch(/BZ_JWT_SECRET: env 와 BZ_JWT_SECRET_FILE 을 동시에 지정할 수 없다/);
  });

  it('없는 파일·빈 파일은 설정 오류(경로는 나와도 내용은 안 나온다)', () => {
    const missing = join(dir, 'nope');
    const { BZ_PEPPER, ...noPepper } = dev;
    void BZ_PEPPER;
    expect(run({ ...noPepper, BZ_PEPPER_FILE: missing }).error).toMatch(/BZ_PEPPER_FILE: 읽을 수 없음\(ENOENT\)/);
    expect(run({ ...noPepper, BZ_PEPPER_FILE: secret('empty', '\n') }).error).toMatch(/BZ_PEPPER_FILE: 빈 파일/);
  });

  // Windows 는 chmod 로 group·other 권한을 만들 수 없어 권한 경고가 안 난다. Linux CI 에서는 돈다.
  it.skipIf(process.platform === 'win32')('group·other 가 읽을 수 있는 파일은 경고(거부하지 않음), 0400·0600 은 경고 없음', () => {
    const { BZ_PEPPER, ...noPepper } = dev;
    void BZ_PEPPER;
    const open = run({ ...noPepper, BZ_PEPPER_FILE: secret('pepper-644', key(2), 0o644) });
    expect(open.error).toBe('');
    expect(open.warnings).toEqual([expect.stringMatching(/BZ_PEPPER_FILE: 권한 0644 .*0400/)]);
    expect(run({ ...noPepper, BZ_PEPPER_FILE: secret('pepper-600', key(2), 0o600) }).warnings).toEqual([]);
  });

  it('S3 자격 증명은 파일 주입이 기본 경로다(둘 중 하나만 파일로 주면 짝 규칙에 걸린다)', () => {
    const r = run({ ...dev, BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'b', BZ_S3_SECRET_ACCESS_KEY_FILE: secret('s3-only', 'x') });
    expect(r.error).toMatch(/BZ_S3_ACCESS_KEY_ID/);
  });
});

describe('api 는 마이그레이터 URL 을 받지 않는다(R44-S1)', () => {
  it('운영에서는 env·파일 모두 거부, 개발에서는 경고만', () => {
    expect(run({ ...prod, BZ_DB_URL_MIGRATOR: 'postgres://m@db/bz' }).error).toMatch(/BZ_DB_URL_MIGRATOR: api 에 주지 않는다/);
    expect(run({ ...prod, BZ_DB_URL_MIGRATOR_FILE: secret('mig', 'postgres://m@db/bz') }).error).toMatch(
      /BZ_DB_URL_MIGRATOR: api 에 주지 않는다/,
    );
    const d = run({ ...dev, BZ_DB_URL_MIGRATOR: 'postgres://m@db/bz' });
    expect(d.error).toBe('');
    expect(d.warnings).toEqual([expect.stringMatching(/BZ_DB_URL_MIGRATOR: api 는 쓰지 않는다/)]);
  });
});

describe('SMTP TLS(R42-M2): BZ_SMTP_REQUIRE_TLS 기본 1, 0 은 개발 loopback(mailpit)에서만', () => {
  const smtp = { BZ_MAILER: 'smtp', BZ_MAIL_FROM: 'a@b.test' };
  it('기본은 운영이 아니어도 STARTTLS 강제(스테이징이 실제 SES 를 써도 낮아지지 않는다)', () => {
    const c = run({ ...dev, ...smtp, BZ_SMTP_HOST: 'email-smtp.ap-northeast-2.amazonaws.com' }).config!;
    expect(smtpOptions(c)).toMatchObject({ secure: false, requireTLS: true });
  });
  it('0 은 개발의 localhost·127.0.0.1·::1 에서만 허용', () => {
    for (const host of ['localhost', '127.0.0.1', '::1'])
      expect(smtpOptions(run({ ...dev, ...smtp, BZ_SMTP_HOST: host, BZ_SMTP_REQUIRE_TLS: '0' }).config!)).toMatchObject({
        requireTLS: false,
      });
    expect(run({ ...dev, ...smtp, BZ_SMTP_HOST: 'smtp.example.com', BZ_SMTP_REQUIRE_TLS: '0' }).error).toMatch(
      /BZ_SMTP_REQUIRE_TLS: 0 은 개발·스테이징의 loopback/,
    );
    expect(run({ ...prod, BZ_SMTP_HOST: '127.0.0.1', BZ_SMTP_REQUIRE_TLS: '0' }).error).toMatch(/BZ_SMTP_REQUIRE_TLS/);
  });
  it('SECURE=1(465)은 연결부터 TLS', () => {
    const c = run({ ...prod, BZ_SMTP_PORT: '465', BZ_SMTP_SECURE: '1' }).config!;
    expect(smtpOptions(c)).toMatchObject({ secure: true });
  });
});
