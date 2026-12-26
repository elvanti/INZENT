import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, PW, startTestApp, type TestApp } from './support';

// 고객 목록 요약(시안 고객 목록-03): 조회 링크 상태·다음 상담·가장 급한 진행 중 청구, 거르기·정렬
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let token: string;
let tenantId: string;
let userId: string;
const ids: Record<string, string> = {};

const call = (method: 'GET' | 'POST', url: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });

/** 링크 행은 쿠폰 예약 트리거·파일 FK 를 건너뛰고 직접 넣는다(링크 발급·제출 흐름은 unclaimed.test 가 본다) */
async function link(customer: string, kind: 'waiting' | 'submitted' | 'expired', decidedAfter = false) {
  const values =
    kind === 'waiting'
      ? `'pending', now() + interval '1 day', null, null, null, now()`
      : kind === 'expired'
        ? `'pending', now() - interval '1 hour', null, null, null, now() - interval '4 days'`
        : `'submitted', now() + interval '1 day', now(), now() - interval '1 hour', gen_random_uuid(), now() - interval '1 day'`;
  await t.pg.exec(`set session_replication_role = replica;
    insert into app.unclaimed_request (tenant_id, customer_id, token_hash, status, expires_at, verified_at, submitted_at, input_file_id, created_at, created_by)
    values ('${tenantId}', '${customer}', decode(md5(random()::text) || md5(random()::text), 'hex'), ${values}, '${userId}');
    ${
      decidedAfter
        ? `insert into app.unclaimed_decision_set (tenant_id, customer_id, file_id, updated_by, updated_at)
           values ('${tenantId}', '${customer}', gen_random_uuid(), '${userId}', now());`
        : ''
    }
    set session_replication_role = default;`);
}

beforeAll(async () => {
  t = await startTestApp();
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(
    `insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`,
    [tpl],
  );
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'ov@c.com', password: PW, name: '설계' } });
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'ov@c.com', password: PW } });
  ({ tenantId, userId } = s.json() as { tenantId: string; userId: string });
  token = l.json().accessToken as string;
  token = (await call('POST', '/me/active-tenant', { tenantId })).json().accessToken as string;
  // 지금(테스트 시계) = 2026-11-18 19:00 서울
  for (const name of ['가갑', '나납', '다답', '라랍', '마맙', '바밥', '사삽'])
    ids[name] = (await call('POST', '/customers', { fields: { name, phone: '010-1234-5678' } })).json().id as string;
  await link(ids['나납']!, 'waiting');
  await link(ids['다답']!, 'submitted');
  await link(ids['라랍']!, 'submitted', true);
  await link(ids['사삽']!, 'expired');
  const consult = (customer: string, at: string) =>
    call('POST', '/consultations', { customerId: ids[customer], customerName: customer, stage: 'first_meeting', at });
  await consult('마맙', '2026-11-18T21:00');
  await consult('마맙', '2026-11-18T09:00'); // 지난 상담은 다음 상담이 아니다
  await consult('바밥', '2026-11-20T10:00');
  await consult('가갑', '2026-12-30T10:00');
  const claim = await call('POST', '/claims', {
    line: 'non_life',
    signMode: 'in_person',
    insuredName: '마맙',
    insuredCustomerId: ids['마맙'],
    accidentType: 'disease',
    accidentDate: '2026-11-01',
    values: { accident_detail_mode: 'attached' },
  });
  expect(claim.statusCode).toBe(201);
}, 180_000);
afterAll(async () => {
  await t?.close();
});

type Item = {
  name: string;
  lookup: { state: string; expiresAt: string | null; submittedAt: string | null };
  nextConsultAt: string | null;
  openClaim: { claimNo: number; status: string; targetCount: number; signExpiresAt: string | null } | null;
};
const list = async (query = '') => {
  const r = await call('GET', `/customers/overview${query}`);
  expect(r.statusCode).toBe(200);
  return r.json() as { items: Item[]; total: number };
};
const names = (items: Item[]) => items.map((i) => i.name);

describe('고객 목록 요약', () => {
  it('조회 상태: 열린 링크=인증 대기, 제출 후 판정 전=결과 도착, 판정 저장=조회 완료, 만료만=보내기 전', async () => {
    const { items, total } = await list();
    expect(total).toBe(7);
    expect(names(items)).toEqual(['가갑', '나납', '다답', '라랍', '마맙', '바밥', '사삽']);
    const state = Object.fromEntries(items.map((i) => [i.name, i.lookup.state]));
    expect(state).toEqual({ 가갑: 'none', 나납: 'waiting', 다답: 'arrived', 라랍: 'done', 마맙: 'none', 바밥: 'none', 사삽: 'none' });
    const waiting = items.find((i) => i.name === '나납')!;
    expect(waiting.lookup.expiresAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(items.find((i) => i.name === '다답')!.lookup.submittedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('다음 상담은 지금 이후 첫 예정 상담(지난 상담 제외), 진행 중 청구는 번호·상태·보험사 수', async () => {
    const { items } = await list();
    const of = (n: string) => items.find((i) => i.name === n)!;
    expect(of('마맙').nextConsultAt).toBe('2026-11-18T21:00');
    expect(of('바밥').nextConsultAt).toBe('2026-11-20T10:00');
    expect(of('나납').nextConsultAt).toBeNull();
    expect(of('마맙').openClaim).toMatchObject({ claimNo: 1, status: 'draft', targetCount: 0, signExpiresAt: null });
    expect(of('가갑').openClaim).toBeNull();
  });

  it('거르기: 조회 상태, 다음 상담(오늘·7일·예정 있음·없음), 이름·전화 검색과 함께', async () => {
    expect(names((await list('?lookup=arrived')).items)).toEqual(['다답']);
    expect(names((await list('?lookup=none')).items)).toEqual(['가갑', '마맙', '바밥', '사삽']);
    expect(names((await list('?next=today')).items)).toEqual(['마맙']);
    expect(names((await list('?next=week')).items)).toEqual(['마맙', '바밥']);
    expect(names((await list('?next=scheduled')).items)).toEqual(['가갑', '마맙', '바밥']);
    expect((await list('?next=none')).total).toBe(4);
    const named = await list(`?q=${encodeURIComponent('ㅁ')}&lookup=none`);
    expect([names(named.items), named.total]).toEqual([['마맙'], 1]);
    expect((await list('?q=5678&lookup=waiting')).total).toBe(1);
  });

  it('정렬: 다음 상담 빠른 순(없으면 뒤, 이름순), 페이지는 total 을 그대로', async () => {
    expect(names((await list('?sort=next')).items)).toEqual(['마맙', '바밥', '가갑', '나납', '다답', '라랍', '사삽']);
    const p = await list('?sort=next&limit=2&offset=1');
    expect([names(p.items), p.total]).toEqual([['바밥', '가갑'], 7]);
  });
});
