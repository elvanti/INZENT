import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, PW, startTestApp, type TestApp } from './support';

// 조직 가입(만들기·참여)·코드 미리보기·승인 대기·일괄 승인·팀·팀장·배치·직책·통계(0057·0058, modules/organization).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
beforeAll(async () => {
  t = await startTestApp();
}, 120_000);
afterAll(async () => {
  await t?.close();
});

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
const call = (method: Method, url: string, token?: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: token ? bearer(token) : {}, payload: payload as object | undefined });
const login = async (email: string) =>
  (await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } })).json()
    .accessToken as string;
const switchTo = async (token: string, tenantId: string) => {
  const r = await call('POST', '/me/active-tenant', token, { tenantId });
  expect(r.statusCode).toBe(200);
  return r.json().accessToken as string;
};
const signupJoin = (email: string, code: string, teamId?: string) =>
  call('POST', '/auth/signup/join', undefined, { email, password: PW, name: email.split('@')[0], code, teamId });

let tenantId: string;
let code: string;
let owner: string; // 조직 토큰
let teamId: string;
let team2: string;

describe('조직 만들기 가입·코드', () => {
  it('가입자가 대표, 조직(org)·코드가 생기고 개인 조직은 없다', async () => {
    const r = await call('POST', '/auth/signup/org', undefined, {
      email: 'boss@x.com',
      password: PW,
      name: '김대표',
      orgName: '가나 지점',
    });
    expect(r.statusCode).toBe(201);
    ({ tenantId, joinCode: code } = r.json());
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{8}$/);
    const tok = await login('boss@x.com');
    expect((await call('GET', '/me', tok)).json().memberships).toEqual([
      expect.objectContaining({ tenantId, role: 'owner', kind: 'org', tenantName: '가나 지점' }),
    ]);
    owner = await switchTo(tok, tenantId);
  });

  it('조직 정보: 코드·대표 목록, 전화·소개 고치기(하이픈은 지운다)', async () => {
    const p = await call('PATCH', '/org', owner, { phone: '02-1234-5678', intro: '안녕하세요' });
    expect(p.statusCode).toBe(200);
    expect(p.json()).toMatchObject({ kind: 'org', phone: '0212345678', intro: '안녕하세요', joinCode: code });
    expect(p.json().officers).toEqual([expect.objectContaining({ office: 'owner', name: '김대표' })]);
  });

  it('팀 만들기, 같은 이름은 409', async () => {
    const a = await call('POST', '/org/teams', owner, { name: '1팀', description: '영업 1팀' });
    expect(a.statusCode).toBe(201);
    teamId = a.json().id;
    team2 = (await call('POST', '/org/teams', owner, { name: '2팀' })).json().id;
    expect((await call('POST', '/org/teams', owner, { name: '1팀' })).json().error.code).toBe('team_name_taken');
  });

  it('코드 미리보기: 하이픈·소문자 허용, 없는 코드 404, 형식이 틀리면 400', async () => {
    const pretty = `${code.slice(0, 4)}-${code.slice(4)}`.toLowerCase();
    const r = await call('GET', `/join/${pretty}`);
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({
      tenantName: '가나 지점',
      teams: [
        { id: teamId, name: '1팀' },
        { id: team2, name: '2팀' },
      ],
    });
    expect((await call('GET', `/join/ZZZZ9999`)).statusCode).toBe(404);
    expect((await call('GET', `/join/!!`)).statusCode).toBe(400);
  });
});

describe('참여 가입·승인', () => {
  let p1: string;
  let p2: string;
  let lead: string;

  it('참여 가입은 승인 대기. 조직 목록엔 없고 내 신청에 보인다', async () => {
    const r = await signupJoin('p1@x.com', code, teamId);
    expect(r.statusCode).toBe(201);
    p1 = r.json().userId;
    const tok = await login('p1@x.com');
    expect((await call('GET', '/me', tok)).json().memberships).toEqual([]);
    expect((await call('GET', '/me/join-requests', tok)).json().requests).toEqual([
      expect.objectContaining({ tenantId, tenantName: '가나 지점', teamName: '1팀' }),
    ]);
    expect((await call('POST', '/me/active-tenant', tok, { tenantId })).statusCode).toBe(403);
    expect((await signupJoin('nope@x.com', 'ZZZZ9999')).json().error.code).toBe('join_not_acceptable');
  });

  it('일괄 승인: 건마다 결과, 없는 신청은 그 건만 실패', async () => {
    p2 = (await signupJoin('p2@x.com', code, team2)).json().userId;
    const lst = await call('GET', '/org/join-requests', owner);
    expect(lst.json().requests.map((x: { userId: string }) => x.userId).sort()).toEqual([p1, p2].sort());
    const ghost = '00000000-0000-4000-8000-00000000dead';
    const r = await call('POST', '/org/join-requests/approve', owner, {
      items: [
        { userId: p1, role: 'planner', teamId },
        { userId: ghost, role: 'planner', teamId },
      ],
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().results).toEqual(
      expect.arrayContaining([
        { userId: p1, ok: true },
        expect.objectContaining({ userId: ghost, ok: false, code: 'not_found' }),
      ]),
    );
    const audits = await t.pg.query<{ c: number }>(
      `select count(*)::int c from audit.audit_log where tenant_id = $1 and action = 'join_approve'`,
      [tenantId],
    );
    expect(audits.rows[0]!.c).toBe(1);
  });

  it('팀장 임명 → 팀장은 자기 팀 신청만 보고 승인, 다른 팀은 forbidden', async () => {
    expect((await call('PUT', `/org/teams/${teamId}/leader`, owner, { userId: p1 })).statusCode).toBe(204);
    lead = await switchTo(await login('p1@x.com'), tenantId);
    const p3 = (await signupJoin('p3@x.com', code, teamId)).json().userId;
    expect((await call('GET', '/org/join-requests', lead)).json().requests.map((x: { userId: string }) => x.userId)).toEqual([
      p3,
    ]);
    const r = await call('POST', '/org/join-requests/approve', lead, {
      items: [
        { userId: p3, role: 'assistant', teamId },
        { userId: p2, role: 'planner', teamId: team2 },
      ],
    });
    expect(r.json().results).toEqual(
      expect.arrayContaining([
        { userId: p3, ok: true },
        expect.objectContaining({ userId: p2, ok: false, code: 'forbidden' }),
      ]),
    );
    const chart = (await call('GET', '/org/chart', owner)).json();
    expect(chart.members.find((m: { userId: string }) => m.userId === p3)).toMatchObject({
      role: 'assistant',
      teamId,
      parentUserId: p1, // 상위자 기본값 = 그 팀 팀장
    });
    expect(chart.teams.find((x: { id: string }) => x.id === teamId).leaderUserId).toBe(p1);
  });

  it('보조는 코드를 못 보고 승인 목록 403, 팀장은 팀 설명만 고친다', async () => {
    const asst = await switchTo(await login('p3@x.com'), tenantId);
    expect((await call('GET', '/org', asst)).json().joinCode).toBeNull();
    expect((await call('GET', '/org/join-requests', asst)).statusCode).toBe(403);
    expect((await call('PATCH', `/org/teams/${teamId}`, lead, { description: '바꿈' })).json().description).toBe('바꿈');
    expect((await call('PATCH', `/org/teams/${team2}`, lead, { description: 'x' })).statusCode).toBe(404);
    expect((await call('POST', '/org/teams', lead, { name: '3팀' })).statusCode).toBe(403);
  });

  it('거절, 이미 가입한 사람은 코드로 다시 신청', async () => {
    const r = await call('POST', '/org/join-requests/reject', owner, { userIds: [p2] });
    expect(r.json().results).toEqual([{ userId: p2, ok: true }]);
    const tok = await login('p2@x.com');
    const again = await call('POST', '/me/join-requests', tok, { code });
    expect(again.statusCode).toBe(201);
    expect(again.json()).toEqual({ tenantId });
  });

  it('배치: 순환은 400, 대표·관리자 임명은 최근 MFA 필요', async () => {
    const p3 = (await call('GET', '/org/chart', owner)).json().members.find((m: { name: string }) => m.name === 'p3').userId;
    const cyc = await call('PUT', `/org/members/${p1}/placement`, owner, { teamId, parentUserId: p3 });
    expect(cyc.json().error.code).toBe('invalid_placement');
    expect((await call('PUT', `/org/members/${p3}/office`, owner, { office: 'admin' })).json().error.code).toBe(
      'mfa_required',
    );
  });
});

describe('통계', () => {
  it('기간·지표 검사, 데이터가 없으면 빈 점', async () => {
    const q = (s: string) => call('GET', `/org/stats?${s}`, owner);
    expect((await q('metric=customer_count&from=2026-12-01&to=2026-12-09')).json()).toEqual({
      metric: 'customer_count',
      unit: 'count',
      points: [],
    });
    expect((await q('metric=nope&from=2026-12-01&to=2026-12-09')).statusCode).toBe(404);
    expect((await q('metric=customer_count&from=2026-12-09&to=2026-12-01')).json().error.code).toBe('invalid_range');
    expect((await q('metric=customer_count&from=2025-01-01&to=2026-12-01')).json().error.code).toBe('invalid_range');
  });
});

describe('두 조직에 속한 사람(PR #23 리뷰)', () => {
  it('다른 조직의 내 신청·소속은 이 조직의 승인 대기·조직도에 섞이지 않는다', async () => {
    const r = await call('POST', '/auth/signup/org', undefined, { email: 'boss2@x.com', password: PW, name: '박대표', orgName: '다라 지점' });
    const other = r.json() as { tenantId: string; joinCode: string };
    const bossUser = await login('boss@x.com');
    expect((await call('POST', '/me/join-requests', bossUser, { code: other.joinCode })).statusCode).toBeLessThan(300);
    const pending = (await call('GET', '/org/join-requests', owner)).json().requests as { name: string }[];
    expect(pending.map((x) => x.name)).not.toContain('김대표');

    const owner2 = await switchTo(await login('boss2@x.com'), other.tenantId);
    const boss = (await call('GET', '/org/join-requests', owner2)).json().requests[0].userId as string;
    expect((await call('POST', '/org/join-requests/approve', owner2, { items: [{ userId: boss, role: 'planner', teamId: null }] })).json().results).toEqual([
      { userId: boss, ok: true },
    ]);
    const chart = (await call('GET', '/org/chart', owner)).json() as { members: { userId: string; role: string }[] };
    expect(chart.members.filter((m) => m.userId === boss)).toEqual([expect.objectContaining({ role: 'owner' })]);
    // 쿠폰 수령자 목록도 이 조직 행만(다라 지점의 플래너 행이 겹쳐 나오지 않게)
    const coupons = (await call('GET', '/coupons', owner)).json() as { members: { userId: string; role: string }[] };
    expect(coupons.members.filter((m) => m.userId === boss)).toEqual([expect.objectContaining({ role: 'owner' })]);
  });
});
