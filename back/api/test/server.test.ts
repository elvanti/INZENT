import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FsObjectStore } from '@inzent/server-core';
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
    expect(() => loadConfig({ ...prod, BZ_DEV_SEED: '1' })).toThrow(/개발 시드/);
  });
  it('개발 시드는 인메모리 PGlite에서만', () => {
    expect(() => loadConfig({ ...base, BZ_DB_URL_APP: 'postgres://bz_app@db/bz', BZ_DEV_SEED: '1' })).toThrow(/PGlite/);
    expect(loadConfig({ ...base, BZ_DEV_PGLITE: '1', BZ_DEV_SEED: '1' }).BZ_DEV_SEED).toBe('1');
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
    s = await startServer(loadConfig({ ...base, BZ_DEV_PGLITE: '1', BZ_DEV_SEED: '1', BZ_LOG_LEVEL: 'error', BZ_OBJECT_DIR: dir }));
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
  it('개발 시드: 게시된 양식으로 청구를 만들 수 있고, 보험사는 (개발용)만', async () => {
    const s1 = (await s.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'seed@x.com', password: 'correct horse battery', name: 's' } })).json();
    const l = (await s.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'seed@x.com', password: 'correct horse battery' } })).json().accessToken;
    const tok = (await s.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: { authorization: `Bearer ${l}` }, payload: { tenantId: s1.tenantId } })).json().accessToken;
    const h = { authorization: `Bearer ${tok}` };
    const ins = (await s.app.inject({ method: 'GET', url: '/v1/insurers?line=non_life', headers: h })).json().items as { name: string }[];
    expect(ins.length).toBe(3);
    expect(ins.every((i) => i.name.startsWith('(개발용)'))).toBe(true);
    const c = await s.app.inject({ method: 'POST', url: '/v1/claims', headers: h, payload: { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', values: { accident_detail_mode: 'attached' } } });
    expect(c.statusCode).toBe(201);
    // 가짜 보험사에 빌려 붙인 실제 원본 배치가 청구 대상에 잡힌다(BZ_FORMS_DIR 없으니 원본 PDF 는 없음)
    const t = await s.app.inject({ method: 'PUT', url: `/v1/claims/${c.json().id}/targets`, headers: h, payload: { targets: [{ insurerId: 9001 }] } });
    const layoutId = t.json().targets[0].formLayoutId as string;
    expect(layoutId).toBeTruthy();
    const lay = (await s.app.inject({ method: 'GET', url: `/v1/claim-form-layouts/${layoutId}`, headers: h })).json();
    expect(lay.fieldMap.length).toBeGreaterThan(10);
    expect(lay.basePdfAvailable).toBe(false);
    // 같은 보험사라도 치아 청구에는 치아 배치(치과치료확인서)
    const dc = await s.app.inject({ method: 'POST', url: '/v1/claims', headers: h, payload: { line: 'dental', signMode: 'in_person', insuredName: '홍길동', values: { first_visit_date: '2026-11-20', onset_cause: 'disease' } } });
    expect(dc.statusCode).toBe(201);
    const dt = await s.app.inject({ method: 'PUT', url: `/v1/claims/${dc.json().id}/targets`, headers: h, payload: { targets: [{ insurerId: 9001 }] } });
    const dentalLayout = dt.json().targets[0].formLayoutId as string;
    expect(dentalLayout).toBeTruthy();
    expect(dentalLayout).not.toBe(layoutId);
    // 고객 동의서는 data/legal 의 실제 본문(개발용 자리표시 아님)
    const docs = (await s.app.inject({ method: 'GET', url: '/v1/consent-documents', headers: h })).json().items as { version: string; consentType: string }[];
    expect([...new Set(docs.map((d) => d.consentType))].sort()).toEqual(['claim_delegation', 'collect_use', 'sensitive', 'third_party', 'unique_id']);
    // 개정본이 있는 유형은 가장 늦은 버전까지 다 들어간다(고유식별 v2)
    expect(docs.filter((d) => d.consentType === 'unique_id').map((d) => d.version).sort()).toEqual(['v1', 'v2']);
  });
});
