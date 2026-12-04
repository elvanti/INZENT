import { uuidV7 } from '@inzent/crypto-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, PW, startTestApp, type TestApp } from '../support';

// 멱등성 리뷰(refactor/idempotency-review.md I-5): createCustomer 재전송.
// 중복 검사는 같은 tx의 SELECT라 실 PG 동시 요청(READ COMMITTED)에서는 둘 다 통과할 수 있다(추정, PGlite는 직렬이라 재현 불가).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let token: string;
const create = (fields: Record<string, unknown>, allowDuplicate = false) =>
  t.app.inject({ method: 'POST', url: '/v1/customers', headers: bearer(token), payload: { fields, allowDuplicate } });
const createWithId = (id: string, fields: Record<string, unknown>, allowDuplicate = false) =>
  t.app.inject({ method: 'POST', url: '/v1/customers', headers: bearer(token), payload: { id, fields, allowDuplicate } });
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

  it('id 없이(이전 클라이언트) 경고 확인 뒤(allowDuplicate=true) 재전송하면 여전히 2명 추가된다(호환 경로, 클라이언트는 id 를 보낸다)', async () => {
    const before = await countByName('김중복');
    const rs = await Promise.all([create(fields, true), create(fields, true)]);
    expect(rs.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(await countByName('김중복')).toBe(before + 2);
  });

  it('I-5 수정: 클라이언트 id 로 allowDuplicate=true 를 재전송하면(순차·동시) 첫 고객을 그대로 돌려준다 — 1명만 추가', async () => {
    const before = await countByName('김중복');
    const id = uuidV7();
    const r1 = await createWithId(id, fields, true);
    const [r2, r3] = await Promise.all([createWithId(id, fields, true), createWithId(id, fields, true)]);
    expect([r1.statusCode, r2!.statusCode, r3!.statusCode]).toEqual([201, 201, 201]);
    expect([r1.json().id, r2!.json().id, r3!.json().id]).toEqual([id, id, id]);
    expect(await countByName('김중복')).toBe(before + 1);
  });

  it('I-5: 첫 요청이 만든 고객은 재전송(allowDuplicate=false)에서 자기 자신의 중복 후보로 잡히지 않는다', async () => {
    const f = { name: '박재전', phone: '01055556666', birthDate: '1990-03-04', gender: 'F' };
    const id = uuidV7();
    expect((await createWithId(id, f)).statusCode).toBe(201);
    const r = await createWithId(id, f);
    expect([r.statusCode, r.json().id]).toEqual([201, id]);
    expect(await countByName('박재전')).toBe(1);
  });

  it('R17-3: 고객 id 는 UUID v7 만 받는다(nil·v4 는 400 validation_failed, 고객 생성 없음)', async () => {
    const f = { name: '버전검사', phone: '01033334444', birthDate: '1975-07-07', gender: 'M' };
    for (const id of ['00000000-0000-0000-0000-000000000000', '1b4e28ba-2fa1-4d2e-a6a9-4c3f8e7a1b2c']) {
      const r = await createWithId(id, f);
      expect([id, r.statusCode, r.json().error.code]).toEqual([id, 400, 'validation_failed']);
    }
    expect(await countByName('버전검사')).toBe(0);
  });

  it('R17-6: 같은 id 재전송인데 다른 필드(메모)를 고쳐 보내면 조용히 버리지 않고 409 customer_id_conflict', async () => {
    const id = uuidV7();
    const f = { name: '메모비교', phone: '01044445555', birthDate: '1982-02-02', gender: 'F', memo: '처음' };
    expect((await createWithId(id, f)).statusCode).toBe(201);
    expect((await createWithId(id, f)).statusCode).toBe(201);
    const r = await createWithId(id, { ...f, memo: '고침' });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'customer_id_conflict']);
  });

  it('I-5: 같은 id 를 다른 내용으로 쓰면 409 customer_id_conflict', async () => {
    const id = uuidV7();
    expect((await createWithId(id, { name: '최아이디', phone: '01077778888', birthDate: '1970-01-01', gender: 'M' })).statusCode).toBe(201);
    const r = await createWithId(id, { name: '다른사람', phone: '01011112222', birthDate: '1971-01-01', gender: 'F' });
    expect([r.statusCode, r.json().error.code]).toEqual([409, 'customer_id_conflict']);
  });

  it('재전송은 지금 행이 아니라 첫 요청과 비교한다: 그사이 고객이 고쳐져도 재전송은 201, 고친 내용과 같은 다른 요청은 409', async () => {
    const id = uuidV7();
    const f = { name: '김원본', phone: '01020203030', birthDate: '1985-05-05', gender: 'M' };
    const r1 = await createWithId(id, f);
    expect(r1.statusCode).toBe(201);
    const v = r1.json().version;
    const p = await t.app.inject({ method: 'PATCH', url: `/v1/customers/${id}`, headers: bearer(token), payload: { version: v, fields: { ...f, name: '이변경' } } });
    expect(p.statusCode).toBe(200);
    const again = await createWithId(id, f);
    expect([again.statusCode, again.json().id, again.json().name]).toEqual([201, id, '이변경']);
    const other = await createWithId(id, { ...f, name: '이변경' });
    expect([other.statusCode, other.json().error.code]).toEqual([409, 'customer_id_conflict']);
  });
});
