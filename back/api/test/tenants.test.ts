import { authorizeRole, roleCan } from '@inzent/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, claimsOf, mailToken, PW, startTestApp, type TestApp } from './support';

// TASK-016 done_when: 테넌트 격리 404/403, assistant 역할이 암호문·래핑본을 받지 못함(상수 테스트), 초대 흐름,
// 플래그 노출(읽기만, D-027), 역할 변경 규칙(D-030), 역할 출처 = 현재 테넌트 membership.
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t?.close();
});

const req = (method: 'GET' | 'POST' | 'PATCH', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
async function signup(email: string): Promise<{ token: string; userId: string; tenantId: string }> {
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: email.split('@')[0] } });
  expect(s.statusCode).toBe(201);
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
  return { token: l.json().accessToken, userId: s.json().userId, tenantId: s.json().tenantId };
}
async function switchTo(token: string, tenantId: string): Promise<string> {
  const r = await req('POST', '/me/active-tenant', token, { tenantId });
  expect(r.statusCode).toBe(200);
  return r.json().accessToken;
}
async function invite(token: string, email: string, role: string) {
  const r = await req('POST', '/tenant/invitations', token, { email, role });
  return { status: r.statusCode, token: r.statusCode === 201 ? mailToken(t.mails.at(-1)!) : null };
}
async function join(email: string, inviteToken: string, tenantId: string) {
  const u = await signup(email);
  expect((await req('POST', '/auth/invitations/accept', u.token, { token: inviteToken })).statusCode).toBe(200);
  return { ...u, token: await switchTo(u.token, tenantId) };
}

let owner: { token: string; userId: string; tenantId: string };
let planner: { token: string; userId: string };
let admin: { token: string; userId: string };

describe('내 정보·조직 전환·기능 플래그', () => {
  it('가입 직후 /me에 개인 조직(owner), 전환하면 tid가 든 access', async () => {
    const o = await signup('owner@x.com');
    const me = await req('GET', '/me', o.token);
    expect(me.json()).toMatchObject({ activeTenantId: null, memberships: [{ tenantId: o.tenantId, role: 'owner', kind: 'solo' }] });
    const token = await switchTo(o.token, o.tenantId);
    expect(claimsOf(token)).toMatchObject({ tid: o.tenantId, sub: o.userId });
    owner = { ...o, token };
  });

  it('조직 선택 전에는 조직 API 403, 구성원이 아닌 조직으로 전환 403', async () => {
    const other = await signup('other@x.com');
    expect((await req('GET', '/me/features', other.token)).json().error.code).toBe('tenant_required');
    expect((await req('POST', '/me/active-tenant', other.token, { tenantId: owner.tenantId })).statusCode).toBe(403);
  });

  it('/me/features는 읽기만(현재 조직의 플래그 값), 쓰기 경로는 없다(D-027)', async () => {
    const r = await req('GET', '/me/features', owner.token);
    expect(r.json().features).toMatchObject({ customer_rrn_storage: true, customer_account_storage: true }); // 0035·0037 기본 켜짐
    for (const m of ['POST', 'PATCH'] as const) expect((await req(m, '/me/features', owner.token, {})).statusCode).toBe(404);
  });
});

describe('초대·구성원·역할 변경 (D-026·D-030)', () => {
  it('owner가 planner·admin 초대 → 각자 가입·수락·전환 → 구성원 목록', async () => {
    const p = await invite(owner.token, 'planner@x.com', 'planner');
    const a = await invite(owner.token, 'admin@x.com', 'admin');
    expect([p.status, a.status]).toEqual([201, 201]);
    planner = await join('planner@x.com', p.token!, owner.tenantId);
    admin = await join('admin@x.com', a.token!, owner.tenantId);
    const list = await req('GET', '/tenant/members', planner.token);
    expect(list.json().members.map((m: { email: string; role: string }) => `${m.email}:${m.role}`).sort()).toEqual([
      'admin@x.com:admin',
      'owner@x.com:owner',
      'planner@x.com:planner',
    ]);
  });

  it('planner는 초대·역할 변경 권한 없음(403)', async () => {
    expect((await invite(planner.token, 'z@x.com', 'planner')).status).toBe(403);
    expect((await req('PATCH', `/tenant/members/${admin.userId}`, planner.token, { role: 'planner' })).statusCode).toBe(403);
  });

  it('admin은 planner↔assistant만, admin 초대·owner 대상·자기 역할 변경은 거부', async () => {
    expect((await req('PATCH', `/tenant/members/${planner.userId}`, admin.token, { role: 'assistant' })).statusCode).toBe(200);
    expect((await req('PATCH', `/tenant/members/${planner.userId}`, admin.token, { role: 'admin' })).statusCode).toBe(403);
    expect((await req('PATCH', `/tenant/members/${owner.userId}`, admin.token, { role: 'planner' })).statusCode).toBe(403);
    expect((await req('PATCH', `/tenant/members/${admin.userId}`, admin.token, { role: 'planner' })).statusCode).toBe(403);
    expect((await invite(admin.token, 'adm2@x.com', 'admin')).status).toBe(403);
    expect((await invite(admin.token, 'p2@x.com', 'planner')).status).toBe(201);
  });

  it('역할 변경 거부는 shared canChangeMemberRole 사전 검사로 같은 403·사유 문구(R03a, #19 B1)', async () => {
    const deny = async (userId: string, token: string, role: string) => {
      const r = await req('PATCH', `/tenant/members/${userId}`, token, { role });
      return [r.statusCode, r.json().error.code, r.json().error.message];
    };
    expect(await deny(planner.userId, admin.token, 'admin')).toEqual([403, 'forbidden', '관리자는 설계사·보조자 사이만 바꿀 수 있습니다.']);
    expect(await deny(owner.userId, admin.token, 'planner')).toEqual([403, 'forbidden', '대표자 역할은 대표자 임명·해임으로만 바꿀 수 있습니다.']);
    expect(await deny(owner.userId, owner.token, 'admin')).toEqual([403, 'forbidden', '자기 역할은 바꿀 수 없습니다.']);
    expect(await deny(planner.userId, owner.token, 'owner')).toEqual([403, 'forbidden', '대표자 역할은 대표자 임명·해임으로만 바꿀 수 있습니다.']);
  });

  it('owner 역할 부여는 이 경로로 불가(소유권 이전 함수 전용)', async () => {
    expect((await req('PATCH', `/tenant/members/${planner.userId}`, owner.token, { role: 'owner' })).statusCode).toBe(403);
  });

  it('역할 출처 = 현재 membership: 역할이 바뀌면 같은 토큰으로도 다음 요청부터 반영', async () => {
    // planner는 위에서 assistant가 됐다. assistant도 초대 권한이 없다
    expect((await invite(planner.token, 'z2@x.com', 'planner')).status).toBe(403);
    await req('PATCH', `/tenant/members/${admin.userId}`, owner.token, { role: 'planner' });
    expect((await invite(admin.token, 'z3@x.com', 'planner')).status).toBe(403); // 토큰은 그대로지만 이제 planner
  });
});

describe('테넌트 격리', () => {
  it('다른 조직 구성원의 역할 변경은 404, 목록에는 내 조직만', async () => {
    const b = await signup('b-owner@x.com');
    const bt = await switchTo(b.token, b.tenantId);
    expect((await req('PATCH', `/tenant/members/${planner.userId}`, bt, { role: 'planner' })).statusCode).toBe(404);
    const list = await req('GET', '/tenant/members', bt);
    expect(list.json().members.map((m: { email: string }) => m.email)).toEqual(['b-owner@x.com']);
  });
});

describe('역할 상수(shared rbac, 016 done_when·D-030)', () => {
  it('assistant는 암호문·래핑본·민감 권한을 받지 못한다', () => {
    for (const p of ['customer.sensitive.read', 'device.approve', 'claim.export_unmasked', 'tenant.export', 'key.loss_declare'])
      expect([p, roleCan('assistant', p)]).toEqual([p, false]);
  });
  it('admin에는 key.loss_declare·소유자 전용·민감 권한이 없다', () => {
    for (const p of ['key.loss_declare', 'tenant.transfer_ownership', 'tenant.close', 'customer.sensitive.read', 'tenant.export'])
      expect([p, authorizeRole({ role: 'admin', permission: p, mfaFresh: true }).allowed]).toEqual([p, false]);
  });
});
