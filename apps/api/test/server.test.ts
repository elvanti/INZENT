import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FsObjectStore } from '../src/adapters/fs-object-store';
import { loadConfig } from '../src/config';
import { startServer, type Server } from '../src/server';

vi.setConfig({ testTimeout: 60_000 });
const key = (n: number) => Buffer.alloc(32, n).toString('base64url');
const base = {
  BZ_JWT_SECRET: key(1),
  BZ_PEPPER: key(2),
  BZ_TOTP_KEY: key(3),
  BZ_WEB_BASE_URL: 'https://app.example.com',
  BZ_ALLOWED_ORIGINS: 'https://app.example.com',
};

describe('설정(fail fast, 값은 오류에 안 나옴)', () => {
  it('개발: PGlite 또는 DB URL 중 하나 필요', () => {
    expect(() => loadConfig({ ...base })).toThrow(/BZ_DB_URL_APP/);
    expect(loadConfig({ ...base, BZ_DEV_PGLITE: '1' })).toMatchObject({ BZ_ENV: 'development', PORT: 8080, BZ_ALLOWED_ORIGINS: ['https://app.example.com'] });
  });
  it('짧은 키는 거부하고 오류 문구에 값이 없다', () => {
    const secret = Buffer.alloc(8, 9).toString('base64url');
    try {
      loadConfig({ ...base, BZ_DEV_PGLITE: '1', BZ_JWT_SECRET: secret });
      throw new Error('should fail');
    } catch (e) {
      expect(String(e)).toContain('BZ_JWT_SECRET');
      expect(String(e)).not.toContain(secret);
    }
  });
  it('운영: PGlite·log 메일러·http 출처 금지, 두 DB URL 필수, 메일 어댑터 필수(벤더 미결)', () => {
    const prod = { ...base, BZ_ENV: 'production', BZ_DB_URL_APP: 'postgres://bz_app@db/bz', BZ_DB_URL_CRYPTO: 'postgres://bz_crypto@db/bz' };
    expect(() => loadConfig({ ...prod, BZ_MAILER: 'log' })).toThrow(/log 메일러/);
    expect(() => loadConfig({ ...prod, BZ_DEV_PGLITE: '1' })).toThrow(/PGlite/);
    expect(() => loadConfig({ ...prod, BZ_ALLOWED_ORIGINS: 'http://app.example.com' })).toThrow(/https/);
    expect(() => loadConfig({ ...prod, BZ_DB_URL_CRYPTO: undefined })).toThrow(/bz_crypto/);
  });
});

describe('FsObjectStore', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bz-obj-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  it('저장·읽기·존재·삭제, 경로 탈출 키 거부', async () => {
    const s = new FsObjectStore(dir);
    await s.put('t/a/b', Uint8Array.of(1, 2, 3));
    expect(await s.get('t/a/b')).toEqual(Uint8Array.of(1, 2, 3));
    expect(await s.exists('t/a/b')).toBe(true);
    await s.delete('t/a/b');
    expect(await s.get('t/a/b')).toBeNull();
    await expect(s.put('../x', Uint8Array.of(1))).rejects.toThrow();
    await expect(s.put('/etc/x', Uint8Array.of(1))).rejects.toThrow();
  });
});

describe('개발 서버(PGlite)', () => {
  let s: Server;
  const dir = mkdtempSync(join(tmpdir(), 'bz-srv-'));
  beforeAll(async () => {
    s = await startServer(loadConfig({ ...base, BZ_DEV_PGLITE: '1', BZ_LOG_LEVEL: 'error', BZ_OBJECT_DIR: dir }));
  }, 120_000);
  afterAll(async () => {
    await s?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  it('health·가입·로그인이 실제 마이그레이션 DB로 돈다', async () => {
    expect((await s.app.inject({ method: 'GET', url: '/v1/health' })).statusCode).toBe(200);
    expect((await s.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'dev@x.com', password: 'correct horse battery', name: 'd' } })).statusCode).toBe(201);
    expect((await s.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'dev@x.com', password: 'correct horse battery' } })).json().accessToken).toBeTruthy();
  });
});
