import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from '../support';

// R02b 특성화(B 묶음): getMe·listMembers·listAudit. 현재 동작을 고정한다(리팩터 전후 비교용).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let ownerNoTenant: string;
let planner: U;

const call = (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, token: string | null, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
async function signup(email: string, name: string) {
  const s = await call('POST', '/auth/signup', null, { email, password: PW, name });
  const l = await call('POST', '/auth/login', null, { email, password: PW });
  return { userId: s.json().userId as string, tenantId: s.json().tenantId as string, token: l.json().accessToken as string };
}
const sw = async (token: string, tenantId: string) => (await call('POST', '/me/active-tenant', token, { tenantId })).json().accessToken as string;

beforeAll(async () => {
  t = await startTestApp();
  const o = await signup('own@ch-tn.com', '가소유');
  ownerNoTenant = o.token;
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  await call('POST', '/tenant/invitations', owner.token, { email: 'p@ch-tn.com', role: 'planner' });
  const inv = mailToken(t.mails.at(-1)!);
  const p = await signup('p@ch-tn.com', '나설계');
  await call('POST', '/auth/invitations/accept', p.token, { token: inv });
  planner = { userId: p.userId, token: await sw(p.token, owner.tenantId) };
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('getMe', () => {
  it('성공: 200 { user, activeTenantId, memberships, security }', async () => {
    const r = await call('GET', '/me', planner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      user: { id: planner.userId, email: 'p@ch-tn.com', name: '나설계', phone: null },
      activeTenantId: owner.tenantId,
      memberships: expect.arrayContaining([{ tenantId: owner.tenantId, tenantName: expect.any(String), kind: expect.any(String), role: 'planner' }]),
      security: { totpEnabled: false, keySetupDoneAt: null, sessionDeviceId: null, mfaAt: null },
      legalPending: false,
    });
    // 가입하면 본인 조직도 생기므로 planner의 멤버십은 2개(본인 조직 owner + 초대 조직 planner)
    expect(r.json().memberships).toHaveLength(2);
    expect((await call('GET', '/me', ownerNoTenant)).json().activeTenantId).toBeNull();
  });

  it('오류: 토큰 없거나 깨진 토큰은 401 unauthorized', async () => {
    for (const tok of [null, 'x.y.z']) {
      const r = await call('GET', '/me', tok);
      expect([r.statusCode, r.json().error.code]).toEqual([401, 'unauthorized']);
    }
  });
});

describe('updateMyProfile', () => {
  it('본인 연락처를 저장·지우고 getMe 에 나온다, 형식이 틀리면 400', async () => {
    const r = await call('PATCH', '/me/profile', planner.token, { phone: ' 010-1234-5678 ' });
    expect([r.statusCode, r.json()]).toEqual([200, { phone: '010-1234-5678' }]);
    expect((await call('GET', '/me', planner.token)).json().user.phone).toBe('010-1234-5678');
    expect((await call('GET', '/me', owner.token)).json().user.phone).toBeNull(); // 다른 사람 행은 그대로
    expect((await call('PATCH', '/me/profile', planner.token, { phone: '전화' })).statusCode).toBe(400);
    expect((await call('PATCH', '/me/profile', planner.token, { phone: '123' })).statusCode).toBe(400);
    expect((await call('PATCH', '/me/profile', null, { phone: null })).statusCode).toBe(401);
    expect((await call('PATCH', '/me/profile', planner.token, { phone: '' })).json()).toEqual({ phone: null });
    expect((await call('GET', '/me', planner.token)).json().user.phone).toBeNull();
  });
});

describe('listMembers', () => {
  it('성공: 200 { members } — active 구성원, 이름순, { userId, name, email, role, status }', async () => {
    const r = await call('GET', '/tenant/members', planner.token);
    expect(r.statusCode).toBe(200);
    expect(r.json().members).toEqual([
      { userId: owner.userId, name: '가소유', email: 'own@ch-tn.com', role: 'owner', status: 'active' },
      { userId: planner.userId, name: '나설계', email: 'p@ch-tn.com', role: 'planner', status: 'active' },
    ]);
  });

  it('오류: 조직 미선택 403 tenant_required, 토큰 없으면 401 unauthorized', async () => {
    const n = await call('GET', '/tenant/members', ownerNoTenant);
    expect([n.statusCode, n.json().error.code]).toEqual([403, 'tenant_required']);
    const u = await call('GET', '/tenant/members', null);
    expect([u.statusCode, u.json().error.code]).toEqual([401, 'unauthorized']);
  });
});

describe('listAudit', () => {
  it('성공: owner는 조직 전체(id 내림차순), limit만큼 차면 nextBefore = 마지막 id', async () => {
    await call('POST', '/tenant/invitations', owner.token, { email: 'p2@ch-tn.com', role: 'planner' }); // 조직 audit 2행 이상
    const r = await call('GET', '/audit', owner.token);
    expect(r.statusCode).toBe(200);
    const items = r.json().items as { id: number; action: string; actorId: string; at: string; meta: object }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.map((i) => i.id)).toEqual([...items.map((i) => i.id)].sort((a, b) => b - a));
    expect(items[0]).toEqual({ id: expect.any(Number), action: expect.any(String), actorType: 'user', actorId: expect.any(String), entityType: expect.anything(), entityId: expect.anything(), at: expect.stringMatching(/Z$/), meta: expect.any(Object) });
    expect(r.json().nextBefore).toBeNull();
    const p1 = (await call('GET', '/audit?limit=1', owner.token)).json();
    expect(p1.items).toHaveLength(1);
    expect(p1.nextBefore).toBe(p1.items[0].id);
    const p2 = (await call('GET', `/audit?limit=1&before=${p1.nextBefore}`, owner.token)).json();
    expect(p2.items[0].id).toBeLessThan(p1.nextBefore);
  });

  it('성공: planner(audit.read_self)는 본인 행위만 본다 — 본인이 남긴 행(delete)은 보이고 owner 행은 안 보인다', async () => {
    // 빈 목록으로도 통과하지 않도록 planner가 조직 범위 audit을 남기는 행위(고객 등록 후 삭제 → action delete, tenant_id 있음)를 먼저 한다.
    // (totp_enroll·device_register 등은 tenant_id 없이 기록되어 조직 audit 목록에 나오지 않는다 — 현재 동작)
    const cid = (await call('POST', '/customers', planner.token, { fields: { name: '감사용고객' } })).json().id as string;
    expect((await call('DELETE', `/customers/${cid}`, planner.token)).statusCode).toBe(204);
    await call('POST', '/tenant/invitations', owner.token, { email: 'p3@ch-tn.com', role: 'planner' }); // owner 행(member_invite) 보장
    const ownerItems = (await call('GET', '/audit', owner.token)).json().items as { actorId: string }[];
    expect(ownerItems.some((i) => i.actorId === owner.userId)).toBe(true); // owner 행이 존재해야 아래 every가 필터를 실제로 검사한다
    const items = (await call('GET', '/audit', planner.token)).json().items as { action: string; actorId: string; entityType: string; entityId: string }[];
    expect(items.length).toBeGreaterThan(0);
    expect(items.every((i) => i.actorId === planner.userId)).toBe(true);
    expect(items).toContainEqual(expect.objectContaining({ action: 'delete', entityType: 'customer', entityId: cid, actorId: planner.userId }));
  });

  it('오류: limit 범위 밖 400 validation_failed, 조직 미선택 403 tenant_required', async () => {
    const v = await call('GET', '/audit?limit=0', owner.token);
    expect([v.statusCode, v.json().error.code]).toEqual([400, 'validation_failed']);
    const n = await call('GET', '/audit', ownerNoTenant);
    expect([n.statusCode, n.json().error.code]).toEqual([403, 'tenant_required']);
  });
});
