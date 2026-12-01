import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(B 묶음): listConsentDocuments·customerConsents. 현재 동작을 고정한다(리팩터 전후 비교용).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let owner: string;
let noTenant: string;
let customerId: string;
const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const doc = (id: string, type: string, version: string, effective: string, retired: string | null = null) =>
  t.pg.query(`insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, effective_at, retired_at) values ($1, $2, $3, $4, 'k', $5, $6)`, [id, type, version, Buffer.alloc(32, 1), effective, retired]);

const ids = { cu1: randomUUID(), cu2: randomUUID(), ui: randomUUID(), future: randomUUID(), retired: randomUUID() };
beforeAll(async () => {
  t = await startTestApp();
  const s = await call('POST', '/auth/signup', null, { email: 'own@ch-co.com', password: PW, name: 'o' });
  noTenant = (await call('POST', '/auth/login', null, { email: 'own@ch-co.com', password: PW })).json().accessToken;
  owner = (await call('POST', '/me/active-tenant', noTenant, { tenantId: s.json().tenantId })).json().accessToken;
  await doc(ids.cu1, 'collect_use', '2026-01', '2026-01-01');
  await doc(ids.cu2, 'collect_use', '2026-06', '2026-06-01');
  await doc(ids.ui, 'unique_id', '2026-01', '2026-01-01');
  await doc(ids.future, 'sensitive', '2099-01', '2099-01-01');
  await doc(ids.retired, 'third_party', '2020-01', '2020-01-01', '2021-01-01');
  customerId = (await call('POST', '/customers', owner, { fields: { name: '홍길동' } })).json().id;
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('listConsentDocuments', () => {
  it('성공: 200, 시행 중인 문서만(미래 시행·폐지 제외), consent_type → effective_at 내림차순', async () => {
    const r = await call('GET', '/consent-documents', owner);
    expect(r.statusCode).toBe(200);
    expect(r.json().items.map((d: { id: string }) => d.id)).toEqual([ids.cu2, ids.cu1, ids.ui]);
    expect(r.json().items[0]).toEqual({ id: ids.cu2, consentType: 'collect_use', version: '2026-06', effectiveAt: '2026-06-01T00:00:00.000Z', requiresReconsent: false });
  });

  it('오류: 토큰 없으면 401 unauthorized, 조직 미선택이면 403 tenant_required', async () => {
    const u = await call('GET', '/consent-documents', null);
    expect([u.statusCode, u.json().error.code]).toEqual([401, 'unauthorized']);
    const n = await call('GET', '/consent-documents', noTenant);
    expect([n.statusCode, n.json().error.code]).toEqual([403, 'tenant_required']);
  });
});

describe('customerConsents', () => {
  it('성공: 200 { ready, statuses } — 기록이 없으면 5종 모두 missing, ready false', async () => {
    const r = await call('GET', `/customers/${customerId}/consents`, owner);
    expect(r.statusCode).toBe(200);
    expect(r.json().ready).toBe(false);
    expect(r.json().statuses.map((s: { consentType: string; state: string }) => [s.consentType, s.state])).toEqual([
      ['collect_use', 'missing'],
      ['unique_id', 'missing'],
      ['sensitive', 'missing'],
      ['third_party', 'missing'],
      ['claim_delegation', 'missing'],
    ]);
    expect(r.json().statuses[0]).toMatchObject({ outdated: false, recordId: null, documentVersion: null, issues: expect.any(Array) });
  });

  it('오류: 없는 고객 404 not_found, id 형식 밖 400 validation_failed', async () => {
    const r = await call('GET', `/customers/${randomUUID()}/consents`, owner);
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    const v = await call('GET', '/customers/x/consents', owner);
    expect([v.statusCode, v.json().error.code]).toEqual([400, 'validation_failed']);
  });
});
