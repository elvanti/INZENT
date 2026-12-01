import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, orgWithKeyedPlanner, PW, startTestApp, type KeyedUser, type TestApp } from './support';

// TASK-016 나머지: 보조자 배정(배정 동안만 설계사 고객이 보임)·대리 접속 승인(24시간 상한·자기 승인 금지·회수), owner/admin 전용.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let owner: string;
let P: KeyedUser;
let assistant: { id: string; token: string };
let staffId: string;
const call = (method: 'GET' | 'POST', url: string, token: string, payload?: unknown) => t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });

beforeAll(async () => {
  t = await startTestApp();
  let tenantId: string;
  ({ tenantId, ownerToken: owner, planner: P } = await orgWithKeyedPlanner(t, 'mb'));
  await call('POST', '/tenant/invitations', owner, { email: 'a-mb@k.com', role: 'assistant' });
  const inv = mailToken(t.mails.at(-1)!);
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'a-mb@k.com', password: PW, name: 'a' } });
  let tok = (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'a-mb@k.com', password: PW } })).json().accessToken;
  await call('POST', '/auth/invitations/accept', tok, { token: inv });
  tok = (await call('POST', '/me/active-tenant', tok, { tenantId })).json().accessToken;
  assistant = { id: s.json().userId, token: tok };
  staffId = (await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'staff@k.com', password: PW, name: 's' } })).json().userId;
  await t.pg.query(`insert into app.platform_staff (user_id, role) values ($1, 'support')`, [staffId]);
  await call('POST', '/customers', P.fresh, { fields: { name: '홍길동' } });
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('보조자 배정', () => {
  const pair = () => ({ assistantUserId: assistant.id, plannerUserId: P.userId });
  const visible = async () => (await call('GET', '/customers', assistant.token)).json().items.length as number;

  it('배정 전에는 설계사 고객이 안 보이고, 배정하면 보이고, 회수하면 다시 안 보인다(재배정 가능)', async () => {
    expect(await visible()).toBe(0);
    expect((await call('POST', '/tenant/assistant-assignments', owner, pair())).statusCode).toBe(201);
    expect(await visible()).toBe(1);
    expect((await call('POST', '/tenant/assistant-assignments', owner, pair())).json().error.code).toBe('already_assigned');
    expect((await call('POST', '/tenant/assistant-assignments/revoke', owner, pair())).statusCode).toBe(204);
    expect(await visible()).toBe(0);
    expect((await call('POST', '/tenant/assistant-assignments', owner, pair())).statusCode).toBe(201);
    expect(await visible()).toBe(1);
    const list = (await call('GET', '/tenant/assistant-assignments', owner)).json().items;
    expect(list).toEqual([expect.objectContaining({ ...pair(), revokedAt: null })]);
    const audits = await t.pg.query<{ m: { outcome: string } }>(`select meta m from audit.audit_log where entity_type = 'assistant_assignment' order by id`);
    expect(audits.rows.map((r) => r.m.outcome)).toEqual(['assigned', 'revoked', 'assigned']);
  });

  it('역할이 맞지 않으면 400, planner·assistant는 배정 권한 없음(403)', async () => {
    expect((await call('POST', '/tenant/assistant-assignments', owner, { assistantUserId: P.userId, plannerUserId: assistant.id })).json().error.code).toBe('bad_roles');
    expect((await call('POST', '/tenant/assistant-assignments', P.fresh, pair())).statusCode).toBe(403);
    expect((await call('GET', '/tenant/assistant-assignments', assistant.token)).statusCode).toBe(403);
  });

  it('보조자가 다른 역할로 바뀌면 배정이 회수되어, 다시 assistant 가 되어도 예전 설계사 고객이 보이지 않는다(0040)', async () => {
    const setRole = (role: string) =>
      t.app.inject({ method: 'PATCH', url: `/v1/tenant/members/${assistant.id}`, headers: bearer(owner), payload: { role } });
    expect(await visible()).toBe(1); // 첫 테스트가 배정해 둔 상태
    expect((await setRole('planner')).statusCode).toBe(200);
    expect((await setRole('assistant')).statusCode).toBe(200);
    expect(await visible()).toBe(0);
    const list = (await call('GET', '/tenant/assistant-assignments', owner)).json().items;
    expect(list).toEqual([expect.objectContaining({ ...pair(), revokedAt: expect.any(String) })]);
    // 다시 배정하면 다시 보인다
    expect((await call('POST', '/tenant/assistant-assignments', owner, pair())).statusCode).toBe(201);
    expect(await visible()).toBe(1);
  });
});

describe('대리 접속 승인', () => {
  it('최대 24시간 승인 → 목록 active → 회수, 감사에 사유 원문 없음', async () => {
    const r = await call('POST', '/tenant/support-access', owner, { staffUserId: staffId, reason: '청구 화면 오류 확인 요청', hours: 2 });
    expect(r.statusCode).toBe(201);
    const id = r.json().id;
    expect((await call('GET', '/tenant/support-access', owner)).json().items).toEqual([expect.objectContaining({ id, staffUserId: staffId, active: true, revokedAt: null })]);
    expect((await call('POST', `/tenant/support-access/${id}/revoke`, owner)).statusCode).toBe(204);
    expect((await call('GET', '/tenant/support-access', owner)).json().items[0]).toMatchObject({ active: false });
    expect((await call('POST', `/tenant/support-access/${id}/revoke`, owner)).statusCode).toBe(404);
    const a = await t.pg.query<{ m: string }>(`select meta::text m from audit.audit_log where action = 'support_access' order by id`);
    expect(a.rows).toHaveLength(2);
    expect(a.rows.map((x) => x.m).join()).not.toContain('청구 화면');
  });

  it('24시간 초과는 스키마 400, 자기 승인 400, 없는 사용자 404, planner는 403', async () => {
    expect((await call('POST', '/tenant/support-access', owner, { staffUserId: staffId, reason: '확인', hours: 25 })).statusCode).toBe(400);
    const me = (await call('GET', '/me', owner)).json().user.id;
    expect((await call('POST', '/tenant/support-access', owner, { staffUserId: me, reason: '확인', hours: 1 })).json().error.code).toBe('bad_grant');
    expect((await call('POST', '/tenant/support-access', owner, { staffUserId: crypto.randomUUID(), reason: '확인', hours: 1 })).statusCode).toBe(404);
    // 가입자라도 플랫폼 지원 담당자가 아니면 승인할 수 없다(0039)
    expect((await call('POST', '/tenant/support-access', owner, { staffUserId: P.userId, reason: '확인', hours: 1 })).statusCode).toBe(404);
    expect((await call('POST', '/tenant/support-access', P.fresh, { staffUserId: staffId, reason: '확인', hours: 1 })).statusCode).toBe(403);
  });
});
