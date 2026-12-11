import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from './support';

// TASK-043(가족·관계 F03)·TASK-047(보험내역 F05, 증권 파일 제외)
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let planner2: U;
const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
async function signup(email: string) {
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: email } });
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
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

let A: string;
let B: string;
let C: string;
beforeAll(async () => {
  t = await startTestApp();
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name, active) values (1, 'ga', '가나손해보험', '가나', true), (9, 'old', '합병됨', '합병', false)`);
  const o = await signup('own@r.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@r.com');
  planner2 = await member('p2@r.com');
  A = await customer(planner, { name: '아버지', gender: 'M', birthDate: '1960-01-01' });
  B = await customer(planner, { name: '아들', gender: 'M', birthDate: '1990-01-01' });
  C = await customer(planner2, { name: '남의고객' });
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('가족·관계(양방향)', () => {
  const rel = (u: U, of: string) => call('GET', `/customers/${of}/relations`, u.token).then((r) => r.json().items);
  it('A의 자녀 B를 등록하면 B 쪽에는 A가 부로 생긴다', async () => {
    const r = await call('POST', `/customers/${A}/relations`, planner.token, { relatedCustomerId: B, relationCode: '자녀' });
    expect(r.statusCode).toBe(201);
    expect(await rel(planner, A)).toEqual([{ relatedCustomerId: B, relatedName: '아들', relationCode: '자녀' }]);
    expect(await rel(planner, B)).toEqual([{ relatedCustomerId: A, relatedName: '아버지', relationCode: '부' }]);
  });

  it('자기 자신·본인 코드·중복은 400, 볼 수 없는 고객과의 연결은 404', async () => {
    const add = (to: string, code: string) => call('POST', `/customers/${A}/relations`, planner.token, { relatedCustomerId: to, relationCode: code });
    expect((await add(A, '배우자')).json().error.code).toBe('relation_self');
    expect((await add(B, '본인')).json().error.code).toBe('relation_self_code');
    expect((await add(B, '자녀')).json().error.code).toBe('relation_duplicate');
    expect((await add(C, '배우자')).statusCode).toBe(404);
  });

  it('삭제하면 양쪽 모두 사라진다', async () => {
    expect((await call('DELETE', `/customers/${B}/relations/${A}`, planner.token)).statusCode).toBe(204);
    expect(await rel(planner, A)).toEqual([]);
    expect(await rel(planner, B)).toEqual([]);
  });
});

describe('보험내역', () => {
  const policy = {
    insurerId: 1,
    line: 'non_life',
    productName: '실손의료비',
    policyNumber: 'P-001',
    insuredCustomerId: null as string | null,
    insuredName: null as string | null,
    contractorName: '아버지',
    premium: '5.5만',
    contractDate: '2020-01-01',
    endTermCode: 'y30',
    paymentTermCode: 'y20',
  };
  let pid: string;

  it('등록: 보험료 읽기(5.5만 → 55000), 계약자·피보험자 연결, 목록 요약(월 보험료·상태)', async () => {
    const r = await call('POST', `/customers/${A}/policies`, planner.token, { ...policy, insuredCustomerId: A });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ customerId: A, premiumKrw: 55000, insurerId: 1, version: 1 });
    pid = r.json().id;
    const l = (await call('GET', `/customers/${A}/policies`, planner.token)).json();
    expect(l).toMatchObject({ monthlyPremiumKrw: 55000, unknownCount: 0 });
    expect(l.items[0]).toMatchObject({ id: pid, status: 'paying', maturityDate: '2050-01-01' });
  });

  it('계약 구분(0032): 기본은 기존 보험, 계약 예정으로 만들 수 있고 수정 때 안 보내면 그대로', async () => {
    expect((await call('GET', `/customers/${A}/policies`, planner.token)).json().items[0].contractStatus).toBe('existing');
    const r = await call('POST', `/customers/${A}/policies`, planner.token, { ...policy, policyNumber: 'P-PLAN', insuredCustomerId: A, contractStatus: 'planned' });
    expect(r.json().contractStatus).toBe('planned');
    const u = await call('PATCH', `/policies/${r.json().id}`, planner.token, { ...policy, policyNumber: 'P-PLAN', insuredCustomerId: A, version: 1 });
    expect(u.json().contractStatus).toBe('planned');
    expect((await call('DELETE', `/policies/${r.json().id}`, planner.token)).statusCode).toBe(204);
  });

  it('증권 붙여 넣기 카드(0059): 보험사 이름·특약을 저장하고, 수정 때 안 보내면 그대로', async () => {
    const riders = [
      { name: '(무)암진단특약', category: '일반암진단비', amountKrw: 30000000 },
      { name: '알수없는특약', category: null, amountKrw: null },
    ];
    const r = await call('POST', `/customers/${A}/policies`, planner.token, { ...policy, policyNumber: 'P-RIDER', insuredCustomerId: A, insurerName: '가나생명', riders });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ insurerName: '가나생명', riders });
    const u = await call('PATCH', `/policies/${r.json().id}`, planner.token, { ...policy, policyNumber: 'P-RIDER', insuredCustomerId: A, version: 1 });
    expect(u.json()).toMatchObject({ insurerName: '가나생명', riders });
    const listed = (await call('GET', `/customers/${A}/policies`, planner.token)).json().items.find((p: { id: string }) => p.id === r.json().id);
    expect(listed).toMatchObject({ insurerName: '가나생명', riders });
    const bad = await call('POST', `/customers/${A}/policies`, planner.token, { ...policy, policyNumber: 'P-BAD', insuredCustomerId: A, riders: [{ name: '', category: null, amountKrw: -1 }] });
    expect(bad.statusCode).toBe(400);
    expect((await call('DELETE', `/policies/${r.json().id}`, planner.token)).statusCode).toBe(204);
  });

  it('검증: 납입 > 만기, 같은 고객·보험사·증권번호 중복, 비활성 보험사, 피보험자 누락은 400', async () => {
    const bad = (over: Record<string, unknown>) => call('POST', `/customers/${A}/policies`, planner.token, { ...policy, insuredCustomerId: A, ...over });
    expect((await bad({ policyNumber: 'P-9', endTermCode: 'y10', paymentTermCode: 'y20' })).json().error.message).toContain('납입 기간');
    expect((await bad({})).json().error.message).toContain('같은 고객·보험사·증권번호'); // P-001 중복
    expect((await bad({ policyNumber: 'P-2', insurerId: 9 })).json().error.message).toContain('보험사');
    expect((await bad({ policyNumber: 'P-3', insuredCustomerId: null, insuredName: null })).json().error.code).toBe('invalid_policy');
  });

  it('남의 고객을 피보험자로 연결하면 거부(DB 정책·검증), 다른 planner는 목록 404', async () => {
    const r = await call('POST', `/customers/${A}/policies`, planner.token, { ...policy, policyNumber: 'P-4', insuredCustomerId: C });
    expect([400, 403]).toContain(r.statusCode);
    expect((await call('GET', `/customers/${A}/policies`, planner2.token)).statusCode).toBe(404);
  });

  it('수정은 version으로(낡으면 409), 삭제는 soft', async () => {
    const u = await call('PATCH', `/policies/${pid}`, planner.token, { ...policy, insuredCustomerId: A, premium: 60000, version: 1 });
    expect(u.json()).toMatchObject({ premiumKrw: 60000, version: 2 });
    expect((await call('PATCH', `/policies/${pid}`, planner.token, { ...policy, insuredCustomerId: A, version: 1 })).json().error.code).toBe('version_conflict');
    expect((await call('DELETE', `/policies/${pid}`, planner.token)).statusCode).toBe(204);
    expect((await call('GET', `/customers/${A}/policies`, planner.token)).json().items).toEqual([]);
  });
});
