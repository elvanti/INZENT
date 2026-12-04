import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MailMessage } from '@inzent/shared';
import { bearer, PW, startTestApp, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-3): createInvitation 재전송, 메일 실패 후 재시도.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let owner: string;
let tenantId: string;
const sent: MailMessage[] = [];
let failMail = false;

const invite = (email: string) =>
  t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(owner), payload: { email, role: 'planner' } });
const invitations = async (email: string) =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from app.invitation where email = $1 and accepted_at is null`, [email])).rows[0]!.n;
const inviteAudits = async () =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from audit.audit_log where action = 'member_invite' and tenant_id = $1`, [tenantId])).rows[0]!.n;

/** 가입 후 로그인 토큰(조직 선택 전). 초대 수락용 */
async function userToken(email: string): Promise<string> {
  await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: 'u' } });
  return (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } })).json().accessToken;
}

beforeAll(async () => {
  t = await startTestApp({
    mailer: {
      send: async (m) => {
        if (failMail) throw Object.assign(new Error('smtp down'), { code: 'ECONNREFUSED' });
        sent.push(m);
        return { messageId: String(sent.length) };
      },
    },
  });
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'own@idem-inv.com', password: PW, name: 'o' } });
  tenantId = s.json().tenantId;
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'own@idem-inv.com', password: PW } });
  owner = (await t.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: bearer(l.json().accessToken), payload: { tenantId } })).json().accessToken;
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('createInvitation 재전송(I-3 수정: 같은 조직·이메일의 수락 전 초대 1개, 재요청 = 새 토큰으로 재발송)', () => {
  it('같은 email 2회 = 수락 전 초대 1건(최신 링크만 유효), 메일 2통(재발송), 감사 2행(두 번째는 resent)', async () => {
    const a0 = await inviteAudits();
    const r1 = await invite('x@idem-inv.com');
    const r2 = await invite('x@idem-inv.com');
    expect([r1.statusCode, r2.statusCode]).toEqual([201, 201]);
    expect([r1.json().mailSent, r2.json().mailSent]).toEqual([true, true]);
    expect(await invitations('x@idem-inv.com')).toBe(1);
    const live = (await t.pg.query<{ id: string }>(`select id from app.invitation where email = 'x@idem-inv.com' and accepted_at is null`)).rows[0]!.id;
    expect(live).toBe(r2.json().invitationId);
    expect(sent.filter((m) => m.to === 'x@idem-inv.com')).toHaveLength(2);
    expect(await inviteAudits()).toBe(a0 + 2);
    const resent = await t.pg.query<{ m: Record<string, string> }>(
      `select meta m from audit.audit_log where action = 'member_invite' and entity_id = $1`,
      [r2.json().invitationId],
    );
    expect(resent.rows[0]!.m).toMatchObject({ role: 'planner', outcome: 'resent' });
    // 이전 링크는 무효(수락 시 invitation_invalid). 최신 링크의 토큰은 두 번째 메일에 있다
    const tokens = sent.filter((m) => m.to === 'x@idem-inv.com').map((m) => /#token=(\S+)/.exec(m.text)![1]!);
    expect(new Set(tokens).size).toBe(2);
    // R17-7: 이전 링크로는 수락할 수 없고(invitation_invalid), 최신 링크로는 수락된다
    const u = await userToken('x@idem-inv.com');
    const accept = (token: string) =>
      t.app.inject({ method: 'POST', url: '/v1/auth/invitations/accept', headers: bearer(u), payload: { token } });
    const old = await accept(tokens[0]!);
    expect([old.statusCode, old.json().error.code]).toEqual([400, 'invitation_invalid']);
    expect((await accept(tokens[1]!)).statusCode).toBe(200);
  });

  it('Promise.all 동시 2건(PGlite 직렬)도 수락 전 초대 1건', async () => {
    const rs = await Promise.all([invite('z@idem-inv.com'), invite('z@idem-inv.com')]);
    expect(rs.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(await invitations('z@idem-inv.com')).toBe(1);
  });

  it('메일 발송이 실패하면 201 mailSent=false(초대·감사는 남되 링크는 전달되지 않음). 다시 보내면 초대는 쌓이지 않고 새 링크가 발송된다', async () => {
    const a0 = await inviteAudits();
    failMail = true;
    const r = await invite('y@idem-inv.com');
    failMail = false;
    expect([r.statusCode, r.json().mailSent]).toEqual([201, false]);
    expect(await invitations('y@idem-inv.com')).toBe(1);
    expect(await inviteAudits()).toBe(a0 + 1);
    const retry = await invite('y@idem-inv.com');
    expect([retry.statusCode, retry.json().mailSent]).toEqual([201, true]);
    expect(await invitations('y@idem-inv.com')).toBe(1);
    expect(sent.filter((m) => m.to === 'y@idem-inv.com')).toHaveLength(1);
  });
});

// R17-2: 교체도 초대 권한 범위(D-030) 안에서만. admin 은 owner 가 낸 admin 초대를 지우거나 바꾸지 못한다
describe('재초대 교체의 역할 경계(R17-2)', () => {
  it('admin 이 같은 이메일을 planner 로 다시 초대하면, 대기 중인 admin 초대가 있으므로 403 이고 초대는 그대로다. owner 는 바꿀 수 있다', async () => {
    // admin 구성원 준비: owner 가 admin 으로 초대 → 가입·수락 → 조직 선택
    const invA = await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(owner), payload: { email: 'adm@idem-inv.com', role: 'admin' } });
    expect(invA.statusCode).toBe(201);
    const tokA = /#token=(\S+)/.exec(sent.filter((m) => m.to === 'adm@idem-inv.com').at(-1)!.text)![1]!;
    const u = await userToken('adm@idem-inv.com');
    expect((await t.app.inject({ method: 'POST', url: '/v1/auth/invitations/accept', headers: bearer(u), payload: { token: tokA } })).statusCode).toBe(200);
    const admin = (await t.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: bearer(u), payload: { tenantId } })).json().accessToken;

    const ownerInv = await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(owner), payload: { email: 'boss@idem-inv.com', role: 'admin' } });
    expect(ownerInv.statusCode).toBe(201);
    const byAdmin = await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(admin), payload: { email: 'boss@idem-inv.com', role: 'planner' } });
    expect([byAdmin.statusCode, byAdmin.json().error.code]).toEqual([403, 'forbidden']);
    const live = await t.pg.query<{ id: string; role: string }>(`select id, role::text as role from app.invitation where email = 'boss@idem-inv.com' and accepted_at is null`);
    expect(live.rows).toEqual([{ id: ownerInv.json().invitationId, role: 'admin' }]);
    // admin 이 낸 planner 초대는 admin 이 다시 낼 수 있고, owner 는 무엇이든 바꿀 수 있다
    expect((await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(admin), payload: { email: 'pl@idem-inv.com', role: 'planner' } })).statusCode).toBe(201);
    expect((await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(admin), payload: { email: 'pl@idem-inv.com', role: 'assistant' } })).statusCode).toBe(201);
    expect((await t.app.inject({ method: 'POST', url: '/v1/tenant/invitations', headers: bearer(owner), payload: { email: 'boss@idem-inv.com', role: 'planner' } })).statusCode).toBe(201);
  });
});
