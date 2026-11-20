import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(A 묶음): listCustomers. 현재 동작을 고정한다(리팩터 전후 비교용).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let planner2: U;

const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
async function signup(email: string) {
  const s = await call('POST', '/auth/signup', null, { email, password: PW, name: email });
  const l = await call('POST', '/auth/login', null, { email, password: PW });
  return { userId: s.json().userId as string, tenantId: s.json().tenantId as string, token: l.json().accessToken as string };
}
const sw = async (token: string, tenantId: string) => (await call('POST', '/me/active-tenant', token, { tenantId })).json().accessToken as string;
async function member(email: string): Promise<U> {
  await call('POST', '/tenant/invitations', owner.token, { email, role: 'planner' });
  const tok = mailToken(t.mails.at(-1)!);
  const u = await signup(email);
  await call('POST', '/auth/invitations/accept', u.token, { token: tok });
  return { userId: u.userId, token: await sw(u.token, owner.tenantId) };
}

let hong: string;
beforeAll(async () => {
  t = await startTestApp();
  const o = await signup('own@ch-cu.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@ch-cu.com');
  planner2 = await member('p2@ch-cu.com');
  hong = (await call('POST', '/customers', planner.token, { fields: { name: '홍길동' } })).json().id;
  await call('POST', '/customers', planner.token, { fields: { name: '김철수' } });
  await call('POST', '/customers', planner2.token, { fields: { name: '남의고객' } });
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('listCustomers', () => {
  it('성공: 200, { items, total }, 이름순, 남의 고객은 안 보인다(RLS), 초성 검색', async () => {
    const r = await call('GET', '/customers', planner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json().total).toBe(2);
    expect(r.json().items.map((c: { name: string }) => c.name)).toEqual(['김철수', '홍길동']);
    expect(r.json().items[1]).toMatchObject({ id: hong, name: '홍길동' });
    const q = (await call('GET', `/customers?q=${encodeURIComponent('ㅎㄱㄷ')}`, planner.token)).json();
    expect(q).toMatchObject({ total: 1, items: [{ id: hong }] });
  });

  it('오류: limit 범위 밖은 400 validation_failed, 토큰 없으면 401 unauthorized', async () => {
    const r = await call('GET', '/customers?limit=0', planner.token);
    expect(r.statusCode).toBe(400);
    expect(r.json().error.code).toBe('validation_failed');
    const u = await call('GET', '/customers', null);
    expect(u.statusCode).toBe(401);
    expect(u.json().error.code).toBe('unauthorized');
  });
});
