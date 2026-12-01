import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, ORIGIN, PW, startTestApp, type TestApp } from './support';

// TASK-017(이번 범위): 로그인·MFA·재설정·refresh 재사용·권한(역할 변경·초대)이 감사에 기록되고, 열람 범위가 제한된다.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t?.close();
});

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, token?: string, payload?: unknown, headers: Record<string, string> = {}) =>
  t.app.inject({ method, url: `/v1${url}`, headers: { ...(token && bearer(token)), ...headers }, payload: payload as object | undefined });
const rows = async (where: string) =>
  (await t.pg.query<{ action: string; actor_id: string | null; tenant_id: string | null; meta: Record<string, string> }>(
    `select action, actor_id, tenant_id, meta from audit.audit_log where ${where} order by id`,
  )).rows;

async function signup(email: string) {
  const s = await call('POST', '/auth/signup', undefined, { email, password: PW, name: 'n' });
  const l = await call('POST', '/auth/login', undefined, { email, password: PW });
  const token = l.json().accessToken as string;
  const sw = await call('POST', '/me/active-tenant', token, { tenantId: s.json().tenantId });
  return { userId: s.json().userId as string, tenantId: s.json().tenantId as string, token: sw.json().accessToken as string, cookie: String(l.headers['set-cookie']).split(';')[0]! };
}

describe('감사 기록', () => {
  it('로그인 성공·실패(없는 계정 포함)는 플랫폼 체인에, 비밀번호·email은 남지 않는다', async () => {
    const o = await signup('aud@x.com');
    await call('POST', '/auth/login', undefined, { email: 'aud@x.com', password: 'wrong password!!' });
    await call('POST', '/auth/login', undefined, { email: 'ghost@x.com', password: PW });
    const r = await rows(`tenant_id is null and action in ('login','login_failed')`);
    expect(r.filter((x) => x.action === 'login' && x.actor_id === o.userId)).toHaveLength(1);
    expect(r.filter((x) => x.action === 'login_failed').map((x) => x.meta.reason).sort()).toEqual(['password', 'unknown_account']);
    const all = JSON.stringify(await rows('true'));
    for (const secret of [PW, 'wrong password!!', 'ghost@x.com', 'aud@x.com']) expect(all).not.toContain(secret);
  });

  it('재설정 요청·완료, refresh 재사용 탐지가 기록된다', async () => {
    const o = await signup('rs@x.com');
    await call('POST', '/auth/password-reset/request', undefined, { email: 'rs@x.com' });
    await call('POST', '/auth/password-reset/confirm', undefined, { token: mailToken(t.mails.at(-1)!), password: 'brand new password' });
    expect((await rows(`actor_id = '${o.userId}' and action = 'password_reset'`))).toHaveLength(1);
    expect((await rows(`action = 'password_reset_request'`)).map((x) => x.meta.outcome)).toContain('sent');

    const l = await call('POST', '/auth/login', undefined, { email: 'rs@x.com', password: 'brand new password' });
    const c0 = String(l.headers['set-cookie']).split(';')[0]!;
    await call('POST', '/auth/refresh', undefined, undefined, { cookie: c0, origin: ORIGIN });
    await t.pg.exec(`update app.refresh_token set used_at = used_at - interval '1 minute' where used_at is not null`);
    await call('POST', '/auth/refresh', undefined, undefined, { cookie: c0, origin: ORIGIN });
    expect(await rows(`action = 'refresh_reuse_detected' and actor_id = '${o.userId}'`)).toHaveLength(1);
  });

  it('역할 변경·초대는 조직 체인에(email 대신 초대 id), 열람은 owner 전체·planner 본인만', async () => {
    const o = await signup('ao@x.com');
    await call('POST', '/tenant/invitations', o.token, { email: 'ap@x.com', role: 'planner' });
    const inviteToken = mailToken(t.mails.at(-1)!);
    const p = await signup('ap@x.com');
    await call('POST', '/auth/invitations/accept', p.token, { token: inviteToken });
    const pt = (await call('POST', '/me/active-tenant', p.token, { tenantId: o.tenantId })).json().accessToken as string;
    expect((await call('PATCH', `/tenant/members/${p.userId}`, o.token, { role: 'assistant' })).statusCode).toBe(200);

    const tenantRows = await rows(`tenant_id = '${o.tenantId}'`);
    expect(tenantRows.map((x) => `${x.action}:${JSON.stringify(x.meta)}`)).toEqual(['member_invite:{"role":"planner"}', 'role_change:{"to_role":"assistant"}']);
    expect(JSON.stringify(tenantRows)).not.toContain('ap@x.com');

    const ownerView = await call('GET', '/audit', o.token);
    expect(ownerView.statusCode).toBe(200);
    expect(ownerView.json().items.map((x: { action: string }) => x.action)).toEqual(['role_change', 'member_invite']);
    const plannerView = await call('GET', '/audit', pt);
    expect(plannerView.statusCode).toBe(200);
    expect(plannerView.json().items).toEqual([]); // 본인 행위만(이 조직에서 한 일 없음)
  });

  it('해시 체인은 이어져 있다(앞 행 row_hash = 다음 행 prev_hash)', async () => {
    const r = await t.pg.query<{ ok: boolean; n: number }>(
      `select bool_and(a.prev_hash = b.row_hash) ok, count(*)::int n from audit.audit_log a
         join audit.audit_log b on a.chain_id = b.chain_id and a.chain_seq = b.chain_seq + 1`,
    );
    expect(r.rows[0]).toMatchObject({ ok: true });
    expect(r.rows[0]!.n).toBeGreaterThan(5);
  });
});
