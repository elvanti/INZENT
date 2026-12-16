import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from './support';

// 0075 상담 기록, 일정·실적 재료 API. 실적은 고객 증권 중 신규 계약(0078). 범위는 DB 정책(고객과 같은 가시성·쓰기)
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

let customerId: string;
beforeAll(async () => {
  t = await startTestApp();
  const o = await signup('own@s.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p1@s.com', 'planner');
  planner2 = await member('p2@s.com', 'planner');
  assistant = await member('as@s.com', 'assistant');
  await t.pg.query(`insert into app.assistant_assignment (tenant_id, assistant_user_id, planner_user_id) values ($1, $2, $3)`, [
    owner.tenantId,
    assistant.userId,
    planner.userId,
  ]);
  const c = await call('POST', '/customers', planner.token, { fields: { name: '김고객', birthDate: '1980-12-25' } });
  customerId = c.json().id;
  await call('POST', `/customers/${customerId}/policies`, planner.token, {
    productName: '든든종신',
    contractDate: '2020-01-10',
    endTermCode: 'y20',
    contractorCustomerId: customerId,
    insuredCustomerId: customerId,
  });
}, 180_000);
afterAll(async () => {
  await t?.close();
});

const consult = { customerName: '박가망', phone: '01011112222', stage: 'first_meeting', at: '2026-12-20T14:30', memo: '첫 만남' };

describe('상담 기록', () => {
  it('등록·수정·완료 표시, 다른 설계사는 못 보고, 대표는 보기만', async () => {
    const r = await call('POST', '/consultations', planner.token, { ...consult, customerId });
    expect(r.statusCode).toBe(201);
    const c = r.json();
    expect(c).toMatchObject({ plannerUserId: planner.userId, customerId, status: 'scheduled', at: '2026-12-20T14:30', version: 1 });

    const u = await call('PATCH', `/consultations/${c.id}`, planner.token, { ...consult, customerId, stage: 'proposal', version: 1 });
    expect(u.json()).toMatchObject({ stage: 'proposal', version: 2 });
    expect((await call('PATCH', `/consultations/${c.id}`, planner.token, { ...consult, version: 1 })).statusCode).toBe(409);

    const done = await call('PUT', `/consultations/${c.id}/status`, planner.token, { status: 'done', version: 2 });
    expect(done.json()).toMatchObject({ status: 'done', version: 3 });

    expect((await call('GET', '/consultations', planner2.token)).json().items).toEqual([]);
    expect((await call('GET', '/consultations', owner.token)).json().items).toHaveLength(1);
    expect((await call('PUT', `/consultations/${c.id}/status`, owner.token, { status: 'canceled', version: 3 })).statusCode).toBe(403);
  });

  it('보조는 배정 설계사 이름으로 등록, 남의 고객을 이으면 403, 잘못된 시각은 400', async () => {
    const a = await call('POST', '/consultations', assistant.token, { ...consult, plannerUserId: planner.userId });
    expect(a.statusCode).toBe(201);
    expect(a.json().plannerUserId).toBe(planner.userId);
    expect((await call('POST', '/consultations', planner2.token, { ...consult, customerId })).statusCode).toBe(403);
    expect((await call('POST', '/consultations', planner.token, { ...consult, at: '2026-02-30T10:00' })).statusCode).toBe(400);
    expect((await call('POST', '/consultations', planner.token, { ...consult, phone: '12345' })).statusCode).toBe(400);
  });

  it('기간으로 거르고, 지우면 목록에서 빠진다', async () => {
    const r = await call('POST', '/consultations', planner.token, { ...consult, at: '2027-01-05T09:00' });
    const id = r.json().id as string;
    const jan = await call('GET', '/consultations?from=2027-01-01&to=2027-01-31', planner.token);
    expect(jan.json().items.map((x: { id: string }) => x.id)).toEqual([id]);
    expect((await call('DELETE', `/consultations/${id}`, planner.token)).statusCode).toBe(204);
    expect((await call('GET', '/consultations?from=2027-01-01&to=2027-01-31', planner.token)).json().items).toEqual([]);
    expect((await call('DELETE', `/consultations/${id}`, planner.token)).statusCode).toBe(404);
  });
});

describe('실적 = 고객 증권 중 신규 계약(0078)', () => {
  // 테스트 시계는 2026-11-18 이다(미래 계약일은 거절)
  const policy = (token: string, body: object, cid = customerId) =>
    call('POST', `/customers/${cid}/policies`, token, { contractorCustomerId: cid, insuredCustomerId: cid, ...body });
  const contracts = async (token: string, month?: string) =>
    (await call('GET', `/performance${month ? `?month=${month}` : ''}`, token)).json().contracts as Record<string, unknown>[];

  it('신규 계약만 실적이고 계약일·월 보험료가 있어야 한다. 대표 실적 재료에는 고객 이름이 없다', async () => {
    expect((await policy(planner.token, { productName: '새보험', contractStatus: 'new', premium: 50000 })).statusCode).toBe(400);
    expect((await policy(planner.token, { productName: '새보험', contractStatus: 'new', contractDate: '2026-11-03' })).statusCode).toBe(400);
    await policy(planner.token, { productName: '제안보험', contractStatus: 'planned', premium: 30000, contractDate: '2026-11-01' });
    const k = await policy(planner.token, { productName: '새보험', contractStatus: 'new', premium: 50000, contractDate: '2026-11-03' });
    expect(k.statusCode).toBe(201);
    expect(k.json()).toMatchObject({ contractStatus: 'new', keepStatus: 'in_force' });

    const got = await contracts(owner.token, '2026-11');
    expect(got).toEqual([
      { id: k.json().id, tenantId: owner.tenantId, plannerUserId: planner.userId, customerId, status: 'in_force', monthlyPremium: 50000, contractDate: '2026-11-03', insurerName: null, productName: '새보험' },
    ]);
    expect(await contracts(planner.token, '2026-11')).toHaveLength(1);
    expect(await contracts(assistant.token, '2026-11')).toHaveLength(1);
    expect(await contracts(planner2.token, '2026-11')).toEqual([]);
    expect((await call('GET', '/performance', assistant.token)).json().assignedPlannerIds).toEqual([planner.userId]);
    // 따로 넣던 실적 계약 API 는 없다
    expect((await call('GET', '/sales-contracts', planner.token)).statusCode).toBe(404);
  });

  it('실효·해지로 바꿔도 계약한 달 실적에 남고, 상태를 안 보내면 그대로 둔다', async () => {
    const id = (await contracts(planner.token, '2026-11'))[0]!.id as string;
    const cur = (await call('GET', `/customers/${customerId}/policies`, planner.token)).json().items.find((p: { id: string }) => p.id === id);
    const body = { productName: cur.productName, contractorCustomerId: customerId, insuredCustomerId: customerId, premium: 50000, contractDate: '2026-11-03' };
    const u = await call('PATCH', `/policies/${id}`, planner.token, { ...body, keepStatus: 'lapsed', version: cur.version });
    expect(u.json()).toMatchObject({ keepStatus: 'lapsed', contractStatus: 'new' });
    expect((await contracts(owner.token, '2026-11'))[0]).toMatchObject({ id, status: 'lapsed' });
    const v = await call('PATCH', `/policies/${id}`, planner.token, { ...body, premium: 60000, version: u.json().version });
    expect(v.json()).toMatchObject({ keepStatus: 'lapsed', premiumKrw: 60000 });
    // 신규 계약의 계약일·보험료를 비우면 거절
    expect((await call('PATCH', `/policies/${id}`, planner.token, { ...body, premium: null, version: v.json().version })).statusCode).toBe(400);
    // 대표는 남의 고객 증권 상태를 바꾸지 못한다
    expect((await call('PATCH', `/policies/${id}`, owner.token, { ...body, keepStatus: 'in_force', version: v.json().version })).statusCode).toBe(403);
  });

  it('제안을 계약 완료(신규 계약)로 바꾸면 실적이 된다', async () => {
    const all = (await call('GET', `/customers/${customerId}/policies`, planner.token)).json().items;
    const p = all.find((x: { productName: string }) => x.productName === '제안보험');
    const body = { productName: '제안보험', contractorCustomerId: customerId, insuredCustomerId: customerId, premium: 30000, contractStatus: 'new', version: p.version };
    expect((await call('PATCH', `/policies/${p.id}`, planner.token, { ...body, contractDate: null })).statusCode).toBe(400);
    expect((await call('PATCH', `/policies/${p.id}`, assistant.token, { ...body, contractDate: '2026-11-01' })).statusCode).toBe(200);
    expect((await contracts(planner.token, '2026-11')).map((c) => c.productName).sort()).toEqual(['새보험', '제안보험']);
  });

  it('해지·실효된 보험과 제안은 일정에 만기를 내지 않는다', async () => {
    const src = async () => (await call('GET', '/schedule/sources?from=2040-01-01&to=2040-01-31', planner.token)).json().policies;
    expect(await src()).toHaveLength(1);
    const p = (await call('GET', `/customers/${customerId}/policies`, planner.token)).json().items.find((x: { productName: string }) => x.productName === '든든종신');
    const body = { productName: '든든종신', contractorCustomerId: customerId, insuredCustomerId: customerId, contractDate: '2020-01-10', endTermCode: 'y20' };
    const u = await call('PATCH', `/policies/${p.id}`, planner.token, { ...body, keepStatus: 'terminated', version: p.version });
    expect(await src()).toEqual([]);
    await call('PATCH', `/policies/${p.id}`, planner.token, { ...body, keepStatus: 'in_force', version: u.json().version });
    expect(await src()).toHaveLength(1);
  });
});

describe('일정 재료', () => {
  it('보이는 고객 생년월일·기존 보험 만기일·기간 안 상담만', async () => {
    const src = async (from: string, to: string) => (await call('GET', `/schedule/sources?from=${from}&to=${to}`, planner.token)).json();
    const s = await src('2026-12-01', '2026-12-31');
    expect(s.customers).toEqual([expect.objectContaining({ id: customerId, birthDate: '1980-12-25', ownerUserId: planner.userId })]);
    expect(s.policies).toEqual([]); // 만기(2040)가 기간 밖
    // 만기가 드는 기간에는 생일이 아니어도 그 고객이 같이 온다
    const m = await src('2040-01-01', '2040-01-31');
    expect(m.policies).toEqual([expect.objectContaining({ customerId, productName: '든든종신', endDate: '2040-01-10' })]);
    expect(m.customers.map((c: { id: string }) => c.id)).toEqual([customerId]);
    // 기간에 생일도 만기도 없으면 고객을 보내지 않는다
    expect((await src('2026-06-01', '2026-06-30')).customers).toEqual([]);
    expect(s.consultations.every((c: { at: string }) => c.at.startsWith('2026-12'))).toBe(true);
    expect((await call('GET', '/schedule/sources?from=2026-12-01&to=2026-12-31', planner2.token)).json().customers).toEqual([]);
    expect((await call('GET', '/schedule/sources?from=2026-12-31&to=2026-12-01', planner.token)).statusCode).toBe(400);
  });

  it('2월 29일 생일은 평년 2월 28일에, 해를 넘는 기간의 생일도 나온다', async () => {
    const add = async (name: string, birthDate: string) =>
      (await call('POST', '/customers', planner2.token, { fields: { name, birthDate } })).json().id as string;
    const leap = await add('윤예시', '1992-02-29');
    const jan = await add('정예시', '1985-01-03');
    const ids = async (from: string, to: string) =>
      (await call('GET', `/schedule/sources?from=${from}&to=${to}`, planner2.token)).json().customers.map((c: { id: string }) => c.id);
    expect(await ids('2027-02-28', '2027-02-28')).toEqual([leap]);
    expect(await ids('2028-02-28', '2028-02-28')).toEqual([]);
    expect(await ids('2028-02-29', '2028-02-29')).toEqual([leap]);
    expect(await ids('2026-12-20', '2027-01-10')).toEqual([jan]);
  });
});

describe('월 목표·기간 안 실적 재료', () => {
  const perf = async (token: string, month: string) => (await call('GET', `/performance?month=${month}`, token)).json();
  const target = (token: string, month: string, premium: number | null) => call('PUT', `/performance/targets/${month}`, token, { premium });

  it('본인이 정한 목표가 그달에만 나오고, 대표도 보며, null 이면 지운다', async () => {
    expect((await target(planner.token, '2026-12', 1_000_000)).statusCode).toBe(204);
    expect((await target(planner.token, '2026-12', 1_500_000)).statusCode).toBe(204);
    const mine = [{ userId: planner.userId, month: '2026-12', premium: 1_500_000 }];
    expect((await perf(planner.token, '2026-12')).targets).toEqual(mine);
    expect((await perf(owner.token, '2026-12')).targets).toEqual(mine);
    expect((await perf(planner2.token, '2026-12')).targets).toEqual([]);
    expect((await perf(planner.token, '2026-11')).targets).toEqual([]);
    expect((await target(planner.token, '2026-12', null)).statusCode).toBe(204);
    expect((await perf(planner.token, '2026-12')).targets).toEqual([]);
  });

  it('보조는 목표를 정하지 못하고, 잘못된 달·금액은 400', async () => {
    expect((await target(assistant.token, '2026-12', 1)).statusCode).toBe(403);
    expect((await target(planner.token, '2026-13', 1)).statusCode).toBe(400);
    expect((await target(planner.token, '2026-12', 0)).statusCode).toBe(400);
  });

  it('달을 주면 그달 계산에 쓰이는 신규 계약만(계약일 기준), 지운 증권·고객은 빠진다', async () => {
    const cid = (await call('POST', '/customers', planner2.token, { fields: { name: '창고객' } })).json().id as string;
    const add = async (contractDate: string, productName = contractDate) =>
      (
        await call('POST', `/customers/${cid}/policies`, planner2.token, {
          productName,
          contractDate,
          premium: 10_000,
          contractStatus: 'new',
          contractorCustomerId: cid,
          insuredCustomerId: cid,
        })
      ).json().id as string;
    const old = await add('2023-09-30');
    const edge = await add('2023-10-01');
    const oct = await add('2026-10-31');
    const next = await add('2026-11-01');
    const gone = await add('2026-10-10');
    await call('DELETE', `/policies/${gone}`, planner2.token);
    const got = (await perf(planner2.token, '2026-10')).contracts.map((c: { id: string }) => c.id);
    expect(got.sort()).toEqual([edge, oct].sort());
    expect(got).not.toContain(old);
    expect(got).not.toContain(next);
    expect((await call('GET', '/performance', planner2.token)).json().contracts).toHaveLength(4);
    await call('DELETE', `/customers/${cid}`, planner2.token);
    expect((await call('GET', '/performance', planner2.token)).json().contracts).toEqual([]);
  });

  it('고객 목록을 한 설계사 것으로 좁힌다', async () => {
    const items = async (url: string) => (await call('GET', url, owner.token)).json().items;
    const names = async (q: string, u: U) =>
      (await items(`/customers?ownerUserId=${u.userId}&q=${encodeURIComponent(q)}`)).map((c: { name: string }) => c.name);
    expect(await names('예시', planner2)).toEqual(['윤예시', '정예시']);
    expect(await names('예시', planner)).toEqual([]);
    expect(await names('김고객', planner)).toEqual(['김고객']);
  });
});

describe('팀 실적(0078 app.team_performance)', () => {
  const team = async (token: string) => (await call('GET', '/performance?month=2026-11', token)).json().team;

  it('팀장은 팀원별, 팀원은 팀 합계를 그달·전달로 보고, 대표·보조·팀 없는 사람은 null', async () => {
    expect(await team(planner.token)).toBeNull(); // 아직 팀 없음
    const teamId = (await call('POST', '/org/teams', owner.token, { name: '1팀' })).json().id as string;
    for (const u of [planner, planner2])
      expect((await call('PUT', `/org/members/${u.userId}/placement`, owner.token, { teamId, parentUserId: null })).statusCode).toBe(204);
    expect((await call('PUT', `/org/teams/${teamId}/leader`, owner.token, { userId: planner.userId })).statusCode).toBe(204);
    const lead = await sw(planner.token, owner.tenantId); // 역할이 team_lead 로 바뀌어 새 토큰
    const cid = (await call('POST', '/customers', planner2.token, { fields: { name: '팀고객' } })).json().id as string;
    const r = await call('POST', `/customers/${cid}/policies`, planner2.token, {
      productName: '팀보험', contractorCustomerId: cid, insuredCustomerId: cid, contractStatus: 'new', premium: 70000, contractDate: '2026-11-10',
    });
    expect(r.statusCode).toBe(201);

    const mine = (await call('GET', '/performance?month=2026-11', lead)).json().contracts.filter((c: { contractDate: string }) => c.contractDate.startsWith('2026-11'));
    const lt = await team(lead);
    expect(lt).toMatchObject({ id: teamId, name: '1팀', lead: true });
    expect(lt.rows).toEqual(
      expect.arrayContaining([
        { userId: planner.userId, month: '2026-11', count: mine.length, premium: mine.reduce((s: number, c: { monthlyPremium: number }) => s + c.monthlyPremium, 0), lostCount: 1 },
        { userId: planner2.userId, month: '2026-11', count: 1, premium: 70000, lostCount: 0 },
      ]),
    );
    const mt = await team(planner2.token);
    expect(mt).toMatchObject({ id: teamId, lead: false });
    expect(mt.rows.filter((x: { month: string }) => x.month === '2026-11')).toEqual([
      { userId: null, month: '2026-11', count: mine.length + 1, premium: lt.rows.filter((x: { month: string }) => x.month === '2026-11').reduce((s: number, x: { premium: number }) => s + x.premium, 0), lostCount: 1 },
    ]);
    // 팀원은 다른 팀원의 계약 자체는 받지 않는다
    expect((await call('GET', '/performance?month=2026-11', planner2.token)).json().contracts.map((c: { productName: string }) => c.productName)).toEqual(['팀보험']);
    expect(await team(owner.token)).toBeNull();
    expect(await team(assistant.token)).toBeNull();
    expect((await call('GET', '/performance', planner2.token)).json().team).toBeNull(); // month 없으면 계산 안 함
  });
});

it('유효한 개별 보험료 3건의 합계가 32비트 범위를 넘어도 팀 실적을 연다', async () => {
  for (let i = 0; i < 3; i++) {
    const r = await call('POST', '/customers/' + customerId + '/policies', await sw(planner.token, owner.tenantId), {
      productName: '검증' + i,
      contractorCustomerId: customerId,
      insuredCustomerId: customerId,
      contractStatus: 'new',
      premium: 800000000,
      contractDate: '2025-09-03',
    });
    expect(r.statusCode).toBe(201);
  }
  const get = (tok: string) => call('GET', '/performance?month=2025-09', tok);
  expect((await get(owner.token)).statusCode).toBe(200);
  expect((await get(planner2.token)).json().team.rows).toContainEqual(
    expect.objectContaining({ month: '2025-09', premium: 2400000000 }),
  );
});
