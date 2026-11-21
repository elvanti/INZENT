import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, PW, startTestApp, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-5): createCustomer 재전송.
// 중복 검사는 같은 tx의 SELECT라 실 PG 동시 요청(READ COMMITTED)에서는 둘 다 통과할 수 있다(추정, PGlite는 직렬이라 재현 불가).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let token: string;
const create = (fields: Record<string, unknown>, allowDuplicate = false) =>
  t.app.inject({ method: 'POST', url: '/v1/customers', headers: bearer(token), payload: { fields, allowDuplicate } });
const countByName = async (name: string) =>
  (await t.pg.query<{ n: number }>(`select count(*)::int n from app.customer where name = $1 and deleted_at is null`, [name])).rows[0]!.n;

beforeAll(async () => {
  t = await startTestApp();
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email: 'own@idem-cu.com', password: PW, name: 'o' } });
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'own@idem-cu.com', password: PW } });
  token = (await t.app.inject({ method: 'POST', url: '/v1/me/active-tenant', headers: bearer(l.json().accessToken), payload: { tenantId: s.json().tenantId } })).json().accessToken;
}, 120_000);
afterAll(async () => {
  await t?.close();
});

describe('createCustomer 재전송', () => {
  const fields = { name: '김중복', phone: '01012345678', birthDate: '1980-01-02', gender: 'M' };

  it('거부로 안전(순차): allowDuplicate=false로 다시 보내면 409 duplicate_candidates + 첫 고객 id, 고객 1명', async () => {
    const r1 = await create(fields);
    expect(r1.statusCode).toBe(201);
    const r2 = await create(fields);
    expect([r2.statusCode, r2.json().error.code]).toEqual([409, 'duplicate_candidates']);
    expect(r2.json().duplicateIds).toEqual([r1.json().id]);
    expect(await countByName('김중복')).toBe(1);
  });

  it('현재 동작(결함 후보): 경고 확인 뒤(allowDuplicate=true) 재전송하면 매번 새 고객 — 2회 = 2명 추가', async () => {
    const before = await countByName('김중복');
    const rs = await Promise.all([create(fields, true), create(fields, true)]);
    expect(rs.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(await countByName('김중복')).toBe(before + 2);
  });
});
