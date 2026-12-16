import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from './support';

// 0079 설계사 프로필·공개 명함·보험사별 사번. 본인만(DB 정책), 명함은 로그인 없이 slug 로
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;

const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
async function signup(email: string) {
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: email.split('@')[0] } });
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
  return { userId: s.json().userId as string, tenantId: s.json().tenantId as string, token: l.json().accessToken as string };
}
const sw = async (token: string, tenantId: string) => (await call('POST', '/me/active-tenant', token, { tenantId })).json().accessToken as string;

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const body = {
  title: '보험 전문가',
  phone: '010-1234-5678',
  fax: '0504-263-0000',
  officeAddress: '서울 예시구 예시로 1',
  intro: '꼼꼼하게 챙깁니다',
  specialties: ['실손', '암보험'],
  careers: [{ year: 2024, text: '예시 우수상' }],
};

beforeAll(async () => {
  t = await startTestApp();
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name, active) values (1, 'ga', '가나생명', '가나', true), (2, 'da', '다라손해보험', '다라', true)`);
  await t.pg.exec(`insert into ref.insurer_line (insurer_id, line, claim_fax_mode) values (1, 'life', 'unknown')`);
  const o = await signup('own@p.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  await call('POST', '/tenant/invitations', owner.token, { email: 'pl@p.com', role: 'planner' });
  const tok = mailToken(t.mails.at(-1)!);
  const p = await signup('pl@p.com');
  await call('POST', '/auth/invitations/accept', p.token, { token: tok });
  planner = { userId: p.userId, token: await sw(p.token, owner.tenantId) };
}, 180_000);
afterAll(async () => {
  await t.close();
});

describe('설계사 프로필(0079)', () => {
  it('처음엔 계정 이름·이메일·조직만, 저장하면 칸을 다듬어 돌려준다', async () => {
    const first = (await call('GET', '/me/planner-profile', planner.token)).json();
    expect(first).toMatchObject({ name: 'pl', email: 'pl@p.com', teamName: null, title: null, specialties: [], careers: [], photo: null, cardSlug: null, insurerCodes: [] });
    const r = await call('PUT', '/me/planner-profile', planner.token, body);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ ...body, phone: '01012345678', fax: '05042630000' });
    expect((await call('PUT', '/me/planner-profile', planner.token, { ...body, phone: '010-12' })).statusCode).toBe(400);
    expect((await call('PUT', '/me/planner-profile', planner.token, { ...body, intro: '가'.repeat(61) })).statusCode).toBe(400);
    // 대표에게는 대표 자신의 빈 프로필만
    expect((await call('GET', '/me/planner-profile', owner.token)).json()).toMatchObject({ title: null, email: 'own@p.com' });
  });

  it('사진은 형식(앞 바이트)이 맞는 300KB 이하 이미지만, 지울 수 있다', async () => {
    const put = (mime: string, buf: Buffer) => call('PUT', '/me/planner-profile/photo', planner.token, { mime, data: buf.toString('base64') });
    expect((await put('image/png', PNG)).statusCode).toBe(204);
    expect((await call('GET', '/me/planner-profile', planner.token)).json().photo).toBe(`data:image/png;base64,${PNG.toString('base64')}`);
    expect((await put('image/jpeg', PNG)).statusCode).toBe(400); // 형식과 내용이 다르다
    expect((await put('image/png', Buffer.from('<svg/>'))).statusCode).toBe(400);
    expect((await put('image/gif', PNG)).statusCode).toBe(400);
    expect((await put('image/png', Buffer.concat([PNG, Buffer.alloc(300_000)]))).statusCode).toBe(400);
    expect((await call('DELETE', '/me/planner-profile/photo', planner.token)).statusCode).toBe(204);
    expect((await call('GET', '/me/planner-profile', planner.token)).json().photo).toBeNull();
    await put('image/png', PNG);
  });

  it('명함을 켜면 로그인 없이 slug 로 보이고, 다시 켜면 이전 링크는 닫히며, 끄면 404', async () => {
    const on = (await call('POST', '/me/planner-profile/card', planner.token, { enabled: true })).json().cardSlug as string;
    expect(on).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const pub = await call('GET', `/public/cards/${on}`);
    expect(pub.statusCode).toBe(200);
    expect(pub.headers['cache-control']).toBe('no-store');
    expect(pub.json()).toEqual({
      name: 'pl', email: 'pl@p.com', orgName: expect.any(String), teamName: null, title: '보험 전문가', phone: '01012345678', fax: '05042630000',
      officeAddress: '서울 예시구 예시로 1', intro: '꼼꼼하게 챙깁니다', specialties: ['실손', '암보험'], careers: [{ year: 2024, text: '예시 우수상' }],
      photo: `data:image/png;base64,${PNG.toString('base64')}`,
    });
    // 보험사 사번은 명함에 싣지 않는다
    expect(JSON.stringify(pub.json())).not.toContain('insurer');
    const again = (await call('POST', '/me/planner-profile/card', planner.token, { enabled: true })).json().cardSlug as string;
    expect(again).not.toBe(on);
    expect((await call('GET', `/public/cards/${on}`)).statusCode).toBe(404);
    expect((await call('POST', '/me/planner-profile/card', planner.token, { enabled: false })).json()).toEqual({ cardSlug: null });
    expect((await call('GET', `/public/cards/${again}`)).statusCode).toBe(404);
    expect((await call('GET', '/public/cards/short')).statusCode).toBe(400);
  });

  it('보험사별 사번은 보험사마다 하나(고치면 덮어씀), 본인 것만 보이고 지운다', async () => {
    expect((await call('PUT', '/me/insurer-codes/1', planner.token, { code: ' 20528925 ' })).statusCode).toBe(204);
    expect((await call('PUT', '/me/insurer-codes/2', planner.token, { code: 'A-1' })).statusCode).toBe(204);
    expect((await call('PUT', '/me/insurer-codes/1', planner.token, { code: '20528926' })).statusCode).toBe(204);
    expect((await call('PUT', '/me/insurer-codes/99', planner.token, { code: 'x' })).statusCode).toBe(400);
    expect((await call('GET', '/me/planner-profile', planner.token)).json().insurerCodes).toEqual([
      { insurerId: 1, insurerName: '가나생명', lines: ['life'], code: '20528926' },
      { insurerId: 2, insurerName: '다라손해보험', lines: [], code: 'A-1' },
    ]);
    expect((await call('GET', '/me/planner-profile', owner.token)).json().insurerCodes).toEqual([]);
    expect((await call('DELETE', '/me/insurer-codes/2', planner.token)).statusCode).toBe(204);
    expect((await call('GET', '/me/planner-profile', planner.token)).json().insurerCodes).toHaveLength(1);
  });
});
