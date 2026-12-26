// R41 설정: 파일 저장소 선택(운영 fs 거부, D-047), s3 필수값, 실행 경로 주입(R40 리뷰 R1: 경로 없음은 시작 전 설정 오류).
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const key = (n: number) => Buffer.alloc(32, n).toString('base64url');
const base = {
  BZ_JWT_SECRET: key(1),
  BZ_PEPPER: key(2),
  BZ_TOTP_KEY: key(3),
  BZ_WEB_BASE_URL: 'https://app.example.com',
  BZ_ALLOWED_ORIGINS: 'https://app.example.com',
};
const dev = { ...base, BZ_DEV_PGLITE: '1' };
const prod = {
  ...base,
  BZ_ENV: 'production',
  BZ_TRUST_PROXY_CIDRS: '172.30.0.0/24', // R45 P1: 운영 필수
  BZ_DB_URL_APP: 'postgres://bz_app@db/bz',
  BZ_DB_URL_CRYPTO: 'postgres://bz_crypto@db/bz',
  BZ_DEVICE_CODE_PEPPER: key(4),
  BZ_KEK_PROVIDER: 'aws-kms',
  BZ_KMS_KEY_ID: 'arn:aws:kms:ap-northeast-2:000000000000:key/test',
};
const s3 = { BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'bz-files' };
const errorOf = (env: Record<string, string | undefined>) => {
  try {
    loadConfig(env);
    return '';
  } catch (e) {
    return String(e);
  }
};

describe('설정: 파일 저장소(D-047)', () => {
  it('기본은 fs(개발), s3 는 버킷·리전·path-style 을 읽는다', () => {
    expect(loadConfig(dev)).toMatchObject({ BZ_OBJECT_STORE: 'fs', BZ_OBJECT_DIR: '.data/objects' });
    expect(
      loadConfig({ ...dev, ...s3, BZ_S3_ENDPOINT: 'http://127.0.0.1:9000', BZ_S3_FORCE_PATH_STYLE: '1' }),
    ).toMatchObject({ BZ_OBJECT_STORE: 's3', BZ_S3_BUCKET: 'bz-files', BZ_S3_REGION: 'ap-northeast-2', BZ_S3_FORCE_PATH_STYLE: '1' });
  });
  it('양식 버킷: 사용자 파일 버킷·키와 섞지 않고, 자격 증명은 둘 다 주거나 둘 다 비운다', () => {
    const forms = { BZ_FORMS_S3_BUCKET: 'bz-forms', BZ_FORMS_S3_ACCESS_KEY_ID: 'fa', BZ_FORMS_S3_SECRET_ACCESS_KEY: 'fb' };
    expect(errorOf({ ...dev, ...s3, BZ_S3_ACCESS_KEY_ID: 'a', BZ_S3_SECRET_ACCESS_KEY: 'b', ...forms })).toBe('');
    expect(errorOf({ ...dev, ...s3, ...forms, BZ_FORMS_S3_BUCKET: 'bz-files' })).toMatch(/BZ_FORMS_S3_BUCKET: 양식 버킷은 사용자 파일 버킷과/);
    expect(errorOf({ ...dev, ...s3, BZ_S3_ACCESS_KEY_ID: 'a', BZ_S3_SECRET_ACCESS_KEY: 'b', ...forms, BZ_FORMS_S3_ACCESS_KEY_ID: 'a' })).toMatch(
      /BZ_FORMS_S3_ACCESS_KEY_ID: 양식 버킷은 사용자 파일 버킷과 다른 키/,
    );
    const secret = 'forms-secret-value';
    const e = errorOf({ ...dev, BZ_FORMS_S3_BUCKET: 'bz-forms', BZ_FORMS_S3_SECRET_ACCESS_KEY: secret });
    expect(e).toMatch(/BZ_FORMS_S3_ACCESS_KEY_ID/);
    expect(e).not.toContain(secret);
  });
  it('CODEF: ID·비밀은 같이 주거나 같이 비우고 공개키는 선택(값은 오류에 안 나옴), 환경 기본은 demo', () => {
    const all = { BZ_CODEF_CLIENT_ID: 'cid', BZ_CODEF_CLIENT_SECRET: 'csec-value', BZ_CODEF_PUBLIC_KEY: 'pk' };
    expect(loadConfig(dev).BZ_CODEF_CLIENT_ID).toBeUndefined();
    expect(loadConfig({ ...dev, ...all })).toMatchObject({ BZ_CODEF_ENV: 'demo' });
    expect(loadConfig({ ...dev, BZ_CODEF_CLIENT_ID: 'cid', BZ_CODEF_CLIENT_SECRET: 'csec-value' }).BZ_CODEF_CLIENT_ID).toBe('cid');
    const e = errorOf({ ...dev, BZ_CODEF_CLIENT_SECRET: 'csec-value' });
    expect(e).toMatch(/BZ_CODEF_CLIENT_ID/);
    expect(e).not.toContain('csec-value');
    expect(errorOf({ ...dev, BZ_CODEF_PUBLIC_KEY: 'pk' })).toMatch(/BZ_CODEF_CLIENT_ID/);
  });
  it('웹 푸시: VAPID 공개키·비밀키·연락처는 셋 다 주거나 셋 다 비운다(비밀키 값은 오류에 안 나옴)', () => {
    const pub = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString('base64url');
    const priv = Buffer.alloc(32, 9).toString('base64url');
    const all = { BZ_WEB_PUSH_PUBLIC_KEY: pub, BZ_WEB_PUSH_PRIVATE_KEY: priv, BZ_WEB_PUSH_SUBJECT: 'mailto:ops@example.com' };
    expect(loadConfig(dev).BZ_WEB_PUSH_PUBLIC_KEY).toBeUndefined();
    expect(loadConfig({ ...dev, ...all }).BZ_WEB_PUSH_PRIVATE_KEY).toHaveLength(32);
    const e = errorOf({ ...dev, BZ_WEB_PUSH_PRIVATE_KEY: priv });
    expect(e).toMatch(/BZ_WEB_PUSH_PUBLIC_KEY/);
    expect(e).not.toContain(priv);
    expect(errorOf({ ...dev, ...all, BZ_WEB_PUSH_PUBLIC_KEY: priv })).toMatch(/BZ_WEB_PUSH_PUBLIC_KEY/);
    expect(errorOf({ ...dev, ...all, BZ_WEB_PUSH_SUBJECT: 'ops@example.com' })).toMatch(/BZ_WEB_PUSH_SUBJECT/);
  });
  it('운영에서 fs 는 시작 실패(명시해도, 기본값이어도)', () => {
    expect(errorOf({ ...prod, BZ_OBJECT_STORE: 'fs' })).toMatch(/BZ_OBJECT_STORE: 운영에서 fs 파일 저장소 금지/);
    expect(errorOf(prod)).toMatch(/BZ_OBJECT_STORE: 운영에서 fs/);
    expect(errorOf({ ...prod, ...s3 })).not.toMatch(/BZ_OBJECT_STORE/);
  });
  it('s3: 버킷 필수, 자격 증명은 둘 다 주거나 둘 다 비운다(값은 오류에 안 나옴)', () => {
    expect(errorOf({ ...dev, BZ_OBJECT_STORE: 's3' })).toMatch(/BZ_S3_BUCKET: s3 저장소는 버킷 필수/);
    const secret = 'super-secret-value';
    const e = errorOf({ ...dev, ...s3, BZ_S3_SECRET_ACCESS_KEY: secret });
    expect(e).toMatch(/BZ_S3_ACCESS_KEY_ID/);
    expect(e).not.toContain(secret);
    expect(errorOf({ ...dev, ...s3, BZ_S3_ACCESS_KEY_ID: 'a', BZ_S3_SECRET_ACCESS_KEY: 'b' })).toBe('');
    expect(errorOf({ ...dev, ...s3, BZ_S3_ENDPOINT: 'not a url' })).toMatch(/BZ_S3_ENDPOINT/);
  });
});

describe('설정: 실행 경로 주입(BZ_MIGRATIONS_DIR·BZ_DATA_DIR)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bz-cfg-'));
  const file = join(dir, 'not-a-dir');
  writeFileSync(file, '');
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('있는 디렉터리면 그대로, 지정하지 않으면 undefined(@yuzu/db·소스 기본값 사용)', () => {
    expect(loadConfig({ ...dev, BZ_MIGRATIONS_DIR: dir, BZ_DATA_DIR: dir })).toMatchObject({
      BZ_MIGRATIONS_DIR: dir,
      BZ_DATA_DIR: dir,
    });
    expect(loadConfig(dev).BZ_MIGRATIONS_DIR).toBeUndefined();
  });
  it('없는 경로·파일이면 ENOENT 크래시 대신 "설정 오류: <변수>: 경로 없음"', () => {
    expect(errorOf({ ...dev, BZ_MIGRATIONS_DIR: join(dir, 'missing') })).toMatch(
      /^Error: 설정 오류: BZ_MIGRATIONS_DIR: 경로 없음/,
    );
    expect(errorOf({ ...dev, BZ_DATA_DIR: file })).toMatch(/설정 오류: BZ_DATA_DIR: 경로 없음/);
  });
});

describe('설정: 메일러(D-048)', () => {
  const smtp = { BZ_MAILER: 'smtp', BZ_SMTP_HOST: 'email-smtp.ap-northeast-2.amazonaws.com', BZ_MAIL_FROM: 'YUZU <no-reply@example.com>' };
  const prodS3 = { ...prod, ...s3 };
  it('개발: 기본은 미지정(LogMailer), smtp 는 호스트·보내는 주소 필수, 포트 기본 587·SECURE 기본 0', () => {
    expect(loadConfig(dev).BZ_MAILER).toBeUndefined();
    expect(loadConfig({ ...dev, BZ_MAILER: 'smtp', BZ_SMTP_HOST: '127.0.0.1', BZ_MAIL_FROM: 'a@b.test' })).toMatchObject({
      BZ_SMTP_PORT: 587,
      BZ_SMTP_SECURE: '0',
    });
    expect(errorOf({ ...dev, BZ_MAILER: 'smtp' })).toMatch(/BZ_SMTP_HOST: smtp 메일러는 호스트 필수.*BZ_MAIL_FROM: smtp 메일러는 보내는 주소 필수/);
    expect(errorOf({ ...dev, ...smtp, BZ_MAIL_FROM: 'a@b.test\r\nBcc: x@evil.test' })).toMatch(/BZ_MAIL_FROM/);
    expect(errorOf({ ...dev, ...smtp, BZ_SMTP_USER: 'u' })).toMatch(/둘 다 주거나 둘 다 비운다/);
  });
  it('운영: log·미지정 거부, smtp 는 자격 증명 필수(값은 오류에 안 나옴)', () => {
    expect(errorOf({ ...prodS3, BZ_MAILER: 'log' })).toMatch(/BZ_MAILER: 운영에서 log 메일러 금지/);
    expect(errorOf(prodS3)).toMatch(/BZ_MAILER: 운영은 BZ_MAILER=smtp 필수/);
    expect(errorOf({ ...prodS3, ...smtp })).toMatch(/운영 SMTP 는 BZ_SMTP_USER·BZ_SMTP_PASSWORD 필수/);
    const pw = 'smtp-secret-password';
    expect(errorOf({ ...prodS3, ...smtp, BZ_SMTP_USER: 'AKIA', BZ_SMTP_PASSWORD: pw })).toBe('');
    expect(errorOf({ ...prodS3, ...smtp, BZ_SMTP_USER: 'AKIA', BZ_SMTP_PASSWORD: pw, BZ_SMTP_PORT: 'x' })).not.toContain(pw);
  });
});

describe('SMTP TLS 강제(운영)', () => {
  const smtp = { BZ_MAILER: 'smtp', BZ_SMTP_HOST: 'smtp.example.com', BZ_MAIL_FROM: 'a@b.test' };
  const auth = { BZ_SMTP_USER: 'u', BZ_SMTP_PASSWORD: 'p' };
  it('운영 587(SECURE=0)은 STARTTLS 필수, 465(SECURE=1)는 연결부터 TLS, 개발 mailpit 은 BZ_SMTP_REQUIRE_TLS=0 으로만 끈다(R42-M2)', async () => {
    const { smtpOptions } = await import('../src/server');
    expect(smtpOptions(loadConfig({ ...prod, ...s3, ...smtp, ...auth }))).toMatchObject({ port: 587, secure: false, requireTLS: true });
    expect(smtpOptions(loadConfig({ ...prod, ...s3, ...smtp, ...auth, BZ_SMTP_PORT: '465', BZ_SMTP_SECURE: '1' }))).toMatchObject({
      port: 465,
      secure: true,
      requireTLS: false,
      auth: { user: 'u', pass: 'p' },
    });
    expect(smtpOptions(loadConfig({ ...dev, ...smtp, BZ_SMTP_HOST: '127.0.0.1', BZ_SMTP_PORT: '1025', BZ_SMTP_REQUIRE_TLS: '0' }))).toMatchObject({ secure: false, requireTLS: false });
  }, 60_000); // 본문의 ../src/server 동적 import가 느린 머신(태블릿)에서 ~15s 걸린다. 단언은 그대로.
});

describe('설정: 기기 등록 코드 페퍼(D-053 T1-1, L9)', () => {
  it('개발은 비워도 되고(BZ_PEPPER에서 파생), 운영은 필수·32바이트 이상(값은 오류에 안 나옴)', () => {
    expect(loadConfig(dev).BZ_DEVICE_CODE_PEPPER).toBeUndefined();
    expect(loadConfig({ ...dev, BZ_DEVICE_CODE_PEPPER: key(5) }).BZ_DEVICE_CODE_PEPPER).toHaveLength(32);
    expect(errorOf({ ...prod, ...s3, BZ_DEVICE_CODE_PEPPER: undefined })).toMatch(/BZ_DEVICE_CODE_PEPPER: 운영은 기기 등록 코드 페퍼 필수/);
    const short = Buffer.alloc(8, 9).toString('base64url');
    const e = errorOf({ ...dev, BZ_DEVICE_CODE_PEPPER: short });
    expect(e).toMatch(/BZ_DEVICE_CODE_PEPPER/);
    expect(e).not.toContain(short);
  });
});

describe('설정: Apple 로그인(0090)', () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const apple = {
    BZ_OAUTH_APPLE_CLIENT_ID: 'com.example.web',
    BZ_OAUTH_APPLE_TEAM_ID: 'TEAM123456',
    BZ_OAUTH_APPLE_KEY_ID: 'KEY1234567',
    BZ_OAUTH_APPLE_PRIVATE_KEY: pem,
  };
  it('넷 다 주거나 넷 다 비운다, 개인 키는 P-256 PEM(값은 오류에 안 나옴)', () => {
    expect(errorOf({ ...dev, ...apple })).toBe('');
    expect(errorOf(dev)).toBe('');
    expect(errorOf({ ...dev, ...apple, BZ_OAUTH_APPLE_KEY_ID: undefined })).toMatch(/넷 다 주거나 넷 다 비운다/);
    const bad = errorOf({ ...dev, ...apple, BZ_OAUTH_APPLE_PRIVATE_KEY: 'secret-but-not-a-key' });
    expect(bad).toMatch(/BZ_OAUTH_APPLE_PRIVATE_KEY/);
    expect(bad).not.toContain('secret-but-not-a-key');
  });
});
