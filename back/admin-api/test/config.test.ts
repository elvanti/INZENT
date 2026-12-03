import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config';

const k = () => randomBytes(32).toString('base64url');
const base = () => ({
  BZ_ADMIN_DB_URL: 'postgres://bz_operator@db/bz',
  BZ_ADMIN_JWT_SECRET: k(),
  BZ_ADMIN_TOTP_KEY: k(),
  BZ_ADMIN_ALLOWED_ORIGIN: 'https://internal.example.com',
});

describe('admin-api 설정', () => {
  it('기본값과 신뢰 프록시 목록', () => {
    const c = loadConfig({ ...base(), BZ_TRUST_PROXY_CIDRS: '172.31.250.0/24, 127.0.0.1' });
    expect(c).toMatchObject({ PORT: 8081, BZ_TRUST_PROXY_CIDRS: ['172.31.250.0/24', '127.0.0.1'] });
  });

  it('출처는 경로 없이, 키는 32바이트·서로 달라야, 버킷은 키와 함께', () => {
    expect(() => loadConfig({ ...base(), BZ_ADMIN_ALLOWED_ORIGIN: 'https://internal.example.com/' })).toThrow(/ALLOWED_ORIGIN/);
    expect(() => loadConfig({ ...base(), BZ_ADMIN_JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    const same = k();
    expect(() => loadConfig({ ...base(), BZ_ADMIN_JWT_SECRET: same, BZ_ADMIN_TOTP_KEY: same })).toThrow(/TOTP_KEY/);
    expect(() => loadConfig({ ...base(), BZ_FORMS_S3_BUCKET: 'b' })).toThrow(ConfigError);
  });

  it('오류에 값을 쓰지 않는다', () => {
    try {
      loadConfig({ ...base(), BZ_ADMIN_JWT_SECRET: 'secret-value-x' });
    } catch (e) {
      expect(String(e)).not.toContain('secret-value-x');
    }
  });
});
