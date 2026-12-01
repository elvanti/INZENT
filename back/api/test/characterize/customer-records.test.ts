import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(A 묶음): listRelations·removeRelation·listPolicies·updatePolicy·deletePolicy. 현재 동작을 고정한다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let planner2: U;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, token: string | null, payload?: unknown) =>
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
const customer = async (u: U, fields: Record<string, unknown>) => (await call('POST', '/customers', u.token, { fields })).json().id as string;
const auditCount = async () => (await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log`)).rows[0]!.n;
const audits = async (entityId: string) =>
  (await t.pg.query<{ action: string; entity_type: string }>(`select action, entity_type from audit.audit_log where entity_id = $1 order by id`, [entityId])).rows;
const relationRows = async (a: string, b: string) =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from app.customer_relation where (customer_id = $1 and related_customer_id = $2) or (customer_id = $2 and related_customer_id = $1)`, [a, b])).rows[0]!.n;

const policy = {
  insurerId: 1,
  line: 'non_life',
  productName: '실손의료비',
  policyNumber: 'P-001',
  insuredName: null as string | null,
  contractorName: '아버지',
  premium: '5.5만',
  contractDate: '2020-01-01',
  endTermCode: 'y30',
  paymentTermCode: 'y20',
};

let C: string;
let seq = 0;
/** 새 부자(父子) 고객 쌍 + 관계(A의 자녀 B, 양방향 2행) */
async function family() {
  seq += 1;
  const A = await customer(planner, { name: `아버지${seq}`, gender: 'M', birthDate: '1960-01-01' });
  const B = await customer(planner, { name: `아들${seq}`, gender: 'M', birthDate: '1990-01-01' });
  expect((await call('POST', `/customers/${A}/relations`, planner.token, { relatedCustomerId: B, relationCode: '자녀' })).statusCode).toBe(201);
  return { A, B, bName: `아들${seq}` };
}
/** 새 고객 + 보험내역 1건 */
async function withPolicy() {
  seq += 1;
  const A = await customer(planner, { name: `계약자${seq}`, gender: 'M', birthDate: '1960-01-01' });
  const pid = (await call('POST', `/customers/${A}/policies`, planner.token, { ...policy, insuredCustomerId: A })).json().id as string;
  return { A, pid };
}

beforeAll(async () => {
  t = await startTestApp();
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name, active) values (1, 'ga', '가나손해보험', '가나', true)`);
  const o = await signup('own@ch-cr.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@ch-cr.com');
  planner2 = await member('p2@ch-cr.com');
  C = await customer(planner2, { name: '남의고객' });
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('listRelations', () => {
  it('성공: 200, { items: [{ relatedCustomerId, relatedName, relationCode }] }', async () => {
    const { A, B, bName } = await family();
    const r = await call('GET', `/customers/${A}/relations`, planner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ items: [{ relatedCustomerId: B, relatedName: bName, relationCode: '자녀' }] });
  });

  it('오류: 볼 수 없는 고객(다른 planner 소유)은 404 not_found', async () => {
    const r = await call('GET', `/customers/${C}/relations`, planner.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  });
});

describe('removeRelation', () => {
  it('성공: 204, 양방향 2행 모두 삭제(하드 삭제), audit 기록 없음(현재 동작 — A-6)', async () => {
    const { A, B } = await family();
    expect(await relationRows(A, B)).toBe(2);
    const before = await auditCount();
    const r = await call('DELETE', `/customers/${A}/relations/${B}`, planner.token);
    expect(r.statusCode).toBe(204);
    expect(await relationRows(A, B)).toBe(0);
    expect(await auditCount()).toBe(before);
  });

  it('오류·원자성(사전 검사형 — RLS로 0행): 다른 planner가 지우면 404 not_found, 양방향 2행 그대로', async () => {
    const { A, B } = await family();
    const r = await call('DELETE', `/customers/${A}/relations/${B}`, planner2.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
    expect(await relationRows(A, B)).toBe(2);
  });

  it('오류: 없는 관계는 404 not_found', async () => {
    const { A, B } = await family();
    await call('DELETE', `/customers/${A}/relations/${B}`, planner.token);
    const r = await call('DELETE', `/customers/${A}/relations/${B}`, planner.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  });
});

describe('listPolicies', () => {
  it('성공: 200, { items(상태·만기 포함), monthlyPremiumKrw, unknownCount }', async () => {
    const { A, pid } = await withPolicy();
    const r = await call('GET', `/customers/${A}/policies`, planner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ monthlyPremiumKrw: 55000, unknownCount: 0 });
    expect(r.json().items).toHaveLength(1);
    expect(r.json().items[0]).toMatchObject({ id: pid, customerId: A, status: 'paying', maturityDate: '2050-01-01', maturingSoon: false, version: 1 });
  });

  it('오류: 볼 수 없는 고객은 404 not_found', async () => {
    const r = await call('GET', `/customers/${C}/policies`, planner.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  });
});

describe('updatePolicy', () => {
  it('성공: 200, 값 반영·version+1, audit 기록 없음(현재 동작 — 감사 기준상 결함 아님)', async () => {
    const { A, pid } = await withPolicy();
    const before = await auditCount();
    const r = await call('PATCH', `/policies/${pid}`, planner.token, { ...policy, insuredCustomerId: A, productName: '암보험', version: 1 });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ id: pid, productName: '암보험', version: 2 });
    expect(await auditCount()).toBe(before);
  });

  it('오류·원자성(사전 검사형 — 0행 갱신): 낡은 version은 409 version_conflict, 행 그대로', async () => {
    const { A, pid } = await withPolicy();
    await call('PATCH', `/policies/${pid}`, planner.token, { ...policy, insuredCustomerId: A, productName: '암보험', version: 1 });
    const r = await call('PATCH', `/policies/${pid}`, planner.token, { ...policy, insuredCustomerId: A, productName: '덮어쓰기', version: 1 });
    expect(r.statusCode).toBe(409);
    expect(r.json().error.code).toBe('version_conflict');
    const row = (await t.pg.query<{ p: string; v: number }>(`select product_name p, version v from app.policy where id = $1`, [pid])).rows[0];
    expect(row).toEqual({ p: '암보험', v: 2 });
  });

  it('오류: 다른 planner에게는 404 not_found(RLS로 안 보임)', async () => {
    const { A, pid } = await withPolicy();
    const r = await call('PATCH', `/policies/${pid}`, planner2.token, { ...policy, insuredCustomerId: A, version: 1 });
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
  });
});

describe('deletePolicy', () => {
  it('성공: 204, audit delete(policy) 1행, 목록에서 빠진다', async () => {
    const { A, pid } = await withPolicy();
    const r = await call('DELETE', `/policies/${pid}`, planner.token);
    expect(r.statusCode).toBe(204);
    expect(await audits(pid)).toEqual([{ action: 'delete', entity_type: 'policy' }]);
    expect((await call('GET', `/customers/${A}/policies`, planner.token)).json().items).toEqual([]);
  });

  it('오류·원자성(사전 검사형 — RLS로 0행): 다른 planner는 404 not_found, 행·audit 변화 없음', async () => {
    const { pid } = await withPolicy();
    const r = await call('DELETE', `/policies/${pid}`, planner2.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
    expect((await t.pg.query(`select 1 from app.policy where id = $1 and deleted_at is null`, [pid])).rows).toHaveLength(1);
    expect(await audits(pid)).toEqual([]);
  });

  it('오류: 이미 지운 내역은 404 not_found, audit은 늘지 않는다', async () => {
    const { pid } = await withPolicy();
    await call('DELETE', `/policies/${pid}`, planner.token);
    const r = await call('DELETE', `/policies/${pid}`, planner.token);
    expect(r.statusCode).toBe(404);
    expect(r.json().error.code).toBe('not_found');
    expect(await audits(pid)).toHaveLength(1);
  });
});
