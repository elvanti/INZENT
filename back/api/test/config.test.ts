// R41 설정: 파일 저장소 선택(운영 fs 거부, D-047), s3 필수값, 실행 경로 주입(R40 리뷰 R1: 경로 없음은 시작 전 설정 오류).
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
  BZ_DB_URL_APP: 'postgres://bz_app@db/bz',
  BZ_DB_URL_CRYPTO: 'postgres://bz_crypto@db/bz',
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

  it('있는 디렉터리면 그대로, 지정하지 않으면 undefined(@bozone/db·소스 기본값 사용)', () => {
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
