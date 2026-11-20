import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(A 묶음): listClaims·deleteClaim. 현재 동작을 고정한다(리팩터 전후 비교용).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let assistant: U;

const call = (method: 'GET' | 'POST' | 'DELETE', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
async function signup(email: string) {
  const s = await call('POST', '/auth/signup', null, { email, password: PW, name: email });
  const l = await call('POST', '/auth/login', null, { email, password: PW });
  return { userId: s.json().userId as string, tenantId: s.json().tenantId as string, token: l.json().accessToken as string };
}
const sw = async (token: string, tenantId: string) => (await call('POST', '/me/active-tenant', token, { tenantId })).json().accessToken as string;
async function member(email: string, role: string): Promise<U> {
  await call('POST', '/tenant/invitations', owner.token, { email, role });
  const tok = mailToken(t.mails.at(-1)!);
  const u = await signup(email);
  await call('POST', '/auth/invitations/accept', u.token, { token: tok });
  return { userId: u.userId, token: await sw(u.token, owner.tenantId) };
}
const createClaim = async (token = planner.token) =>
  (await call('POST', '/claims', token, { line: 'non_life', signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', values: { accident_detail_mode: 'attached' } })).json().id as string;
const audits = async (entityId: string) =>
  (await t.pg.query<{ action: string; entity_type: string }>(`select action, entity_type from audit.audit_log where entity_id = $1 order by id`, [entityId])).rows;
const deletedAt = async (id: string) => (await t.pg.query<{ d: string | null }>(`select deleted_at::text d from app.claim where id = $1`, [id])).rows[0]!.d;

beforeAll(async () => {
  t = await startTestApp();
  const tpl = readFileSync(fileURLToPath(new URL('../../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  const o = await signup('own@ch-cl.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@ch-cl.com', 'planner');
  assistant = await member('a@ch-cl.com', 'assistant');
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('listClaims', () => {
  it('성공: 200, { items: 요약[], total }', async () => {
    const id = await createClaim();
    const r = await call('GET', '/claims', planner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json().total).toBe(r.json().items.length);
    expect(r.json().items.find((c: { id: string }) => c.id === id)).toMatchObject({ id, status: 'draft', tab: 'drafting', line: 'non_life', ownerUserId: planner.userId });
  });

  it('오류: 모르는 tab은 400 validation_failed, 토큰 없으면 401 unauthorized', async () => {
    const r = await call('GET', '/claims?tab=nope', planner.token);
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('validation_failed');
    const u = await call('GET', '/claims', null);
    expect(u.statusCode).toBe(401);
    expect(u.json().error.code).toBe('unauthorized');
  });
});

describe('deleteClaim', () => {
  it('성공: 204, deleted_at 기록, audit delete(claim) 1행, 목록에서 빠진다', async () => {
    const id = await createClaim();
    const r = await call('DELETE', `/claims/${id}`, planner.token);
    expect(r.statusCode).toBe(204);
    expect(await deletedAt(id)).not.toBeNull();
    expect(await audits(id)).toEqual([{ action: 'delete', entity_type: 'claim' }]);
    expect((await call('GET', '/claims', planner.token)).json().items.map((c: { id: string }) => c.id)).not.toContain(id);
  });

  it('오류: 이미 지운 청구는 404 not_found, audit은 늘지 않는다', async () => {
    const id = await createClaim();
    await call('DELETE', `/claims/${id}`, planner.token);
    const r = await call('DELETE', `/claims/${id}`, planner.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
    expect(await audits(id)).toHaveLength(1);
  });

  it('오류·원자성: assistant(claim.delete 없음)는 403 forbidden, 청구·audit 변화 없음', async () => {
    const id = await createClaim();
    const r = await call('DELETE', `/claims/${id}`, assistant.token);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('forbidden');
    expect(await deletedAt(id)).toBeNull();
    expect(await audits(id)).toEqual([]);
  });
});
