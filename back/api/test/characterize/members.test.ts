import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(B 묶음): revokeAssistantAssignment·listAssistantAssignments·listSupportAccess. 현재 동작을 고정한다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let assistant: U;
let staffId: string;

const call = (method: 'GET' | 'POST', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const q = async <T>(text: string, params: unknown[] = []) => (await t.pg.query<T>(text, params)).rows;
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
const pair = () => ({ assistantUserId: assistant.userId, plannerUserId: planner.userId });
const revokeAudits = async () =>
  (await q<{ n: number }>(`select count(*)::int n from audit.audit_log where entity_type = 'assistant_assignment' and meta->>'outcome' = 'revoked'`))[0]!.n;

beforeAll(async () => {
  t = await startTestApp();
  const o = await signup('own@ch-mb.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@ch-mb.com', 'planner');
  assistant = await member('a@ch-mb.com', 'assistant');
  staffId = (await signup('staff@ch-mb.com')).userId;
  await t.pg.query(`insert into app.platform_staff (user_id, role) values ($1, 'support')`, [staffId]);
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('listAssistantAssignments', () => {
  it('성공: 200 { items } — 처음엔 빈 목록, 배정하면 { assistantUserId, plannerUserId, createdAt, revokedAt: null }', async () => {
    expect((await call('GET', '/tenant/assistant-assignments', owner.token)).json()).toEqual({ items: [] });
    expect((await call('POST', '/tenant/assistant-assignments', owner.token, pair())).statusCode).toBe(201);
    const r = await call('GET', '/tenant/assistant-assignments', owner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toEqual([{ ...pair(), createdAt: expect.stringMatching(/Z$/), revokedAt: null }]);
  });

  it('오류: planner·assistant는 403 forbidden(member.manage 없음)', async () => {
    for (const u of [planner, assistant]) {
      const r = await call('GET', '/tenant/assistant-assignments', u.token);
      expect([r.statusCode, r.json().error.code]).toEqual([403, 'forbidden']);
    }
  });
});

describe('revokeAssistantAssignment', () => {
  it('오류: planner는 403 forbidden — 배정은 그대로, audit 없음(원자성)', async () => {
    const n = await revokeAudits();
    const r = await call('POST', '/tenant/assistant-assignments/revoke', planner.token, pair());
    expect([r.statusCode, r.json().error.code]).toEqual([403, 'forbidden']);
    expect(await q(`select 1 from app.assistant_assignment where assistant_user_id = $1 and revoked_at is null`, [assistant.userId])).toHaveLength(1);
    expect(await revokeAudits()).toBe(n);
  });

  it('성공: 204, revoked_at 기록, audit role_change(assistant_assignment, outcome revoked) 1행', async () => {
    const n = await revokeAudits();
    const r = await call('POST', '/tenant/assistant-assignments/revoke', owner.token, pair());
    expect(r.statusCode).toBe(204);
    expect((await call('GET', '/tenant/assistant-assignments', owner.token)).json().items[0].revokedAt).toEqual(expect.any(String));
    const a = await q<{ action: string; entity_id: string; meta: Record<string, string> }>(
      `select action, entity_id, meta from audit.audit_log where entity_type = 'assistant_assignment' order by id desc limit 1`,
    );
    expect(a[0]).toEqual({ action: 'role_change', entity_id: assistant.userId, meta: { role: 'assistant', outcome: 'revoked' } });
    expect(await revokeAudits()).toBe(n + 1);
  });

  it('오류: 이미 회수했거나 없는 배정은 404 not_found, audit 늘지 않음', async () => {
    const n = await revokeAudits();
    const r = await call('POST', '/tenant/assistant-assignments/revoke', owner.token, pair());
    expect([r.statusCode, r.json().error.code]).toEqual([404, 'not_found']);
    const x = await call('POST', '/tenant/assistant-assignments/revoke', owner.token, { assistantUserId: planner.userId, plannerUserId: assistant.userId });
    expect(x.statusCode).toBe(404);
    expect(await revokeAudits()).toBe(n);
  });
});

describe('listSupportAccess', () => {
  it('성공: 200 { items } — 승인 1건의 형태(active true, revokedAt null)', async () => {
    expect((await call('GET', '/tenant/support-access', owner.token)).json()).toEqual({ items: [] });
    const g = (await call('POST', '/tenant/support-access', owner.token, { staffUserId: staffId, reason: '화면 오류 확인', hours: 2 })).json();
    const r = await call('GET', '/tenant/support-access', owner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json().items).toEqual([
      { id: g.id, staffUserId: staffId, approvedBy: owner.userId, reason: '화면 오류 확인', startsAt: expect.any(String), expiresAt: g.expiresAt, revokedAt: null, active: true },
    ]);
  });

  it('오류: planner는 403 forbidden, 토큰 없으면 401 unauthorized', async () => {
    const r = await call('GET', '/tenant/support-access', planner.token);
    expect([r.statusCode, r.json().error.code]).toEqual([403, 'forbidden']);
    const u = await call('GET', '/tenant/support-access', null);
    expect([u.statusCode, u.json().error.code]).toEqual([401, 'unauthorized']);
  });
});
