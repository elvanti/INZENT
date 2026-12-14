import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from './support';

// A05 청구내역 엑셀(가린 표만)·A08 일괄 전송 점검
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let planner2: U;
let assistant: U;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
async function signup(email: string) {
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: email } });
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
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

const base = { signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', accidentDate: '2026-11-01', values: { accident_detail_mode: 'attached' } };
let mine: string;
let theirs: string;
beforeAll(async () => {
  t = await startTestApp();
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나'), (2, 'da', '다라손해보험', '다라');
                   insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at, claim_fax_mode) values
                     (1, 'non_life', '0212345678', 'https://example.com', '2026-11-01', 'fixed')`);
  const o = await signup('own@ex.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@ex.com', 'planner');
  planner2 = await member('p2@ex.com', 'planner');
  assistant = await member('as@ex.com', 'assistant');
  mine = (await call('POST', '/claims', planner.token, { line: 'non_life', ...base, memo: '=SUM(A1) 메모' })).json().id;
  await call('PUT', `/claims/${mine}/targets`, planner.token, { targets: [{ insurerId: 2 }, { insurerId: 1 }] });
  theirs = (await call('POST', '/claims', planner2.token, { line: 'non_life', ...base, insuredName: '김철수' })).json().id;
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('청구내역 엑셀', () => {
  it('보이는 청구만, 이름은 가운데 가림, 메모 열 없음, 보험사는 순서대로. 감사에 남는다', async () => {
    const r = await call('GET', '/claims/export', planner.token);
    expect(r.statusCode).toBe(200);
    const [head, ...rows] = r.json().rows as (string | number)[][];
    expect(head).not.toContain('메모');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual([1, '작성 중', '손해보험', '홍*동', '질병', '2026-11-01', '다라, 가나', expect.any(String), '', '', '', '', '']);
    expect(JSON.stringify(r.json())).not.toContain('SUM');
    const a = await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log where action = 'export' and actor_id = $1`, [planner.userId]);
    expect(a.rows[0]!.n).toBe(1);
    // 대표는 조직 전체
    expect((await call('GET', '/claims/export', owner.token)).json().rows).toHaveLength(3);
  });

  it('탭으로 거른다', async () => {
    expect((await call('GET', '/claims/export?tab=completed', planner.token)).json().rows).toHaveLength(1);
  });
});

describe('일괄 전송 점검', () => {
  it('작성 중은 "보낼 수 있는 상태 아님", 남의 청구는 빼고, 대표·보조는 권한 없음', async () => {
    const r = await call('POST', '/claims/bulk-check', planner.token, { ids: [mine, theirs] });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ send: [], retry: [], targetCount: 0, max: 20 });
    expect(r.json().skipped).toEqual([expect.objectContaining({ id: mine, reason: 'not_ready', targetCount: 2 })]);
    const o = (await call('POST', '/claims/bulk-check', owner.token, { ids: [mine, theirs] })).json();
    expect(o.skipped.map((s: { reason: string }) => s.reason)).toEqual(['no_permission', 'no_permission']);
    expect((await call('POST', '/claims/bulk-check', assistant.token, { ids: [mine] })).json().skipped).toEqual([]);
    expect((await call('POST', '/claims/bulk-check', planner.token, { ids: [] })).statusCode).toBe(400);
  });
});
