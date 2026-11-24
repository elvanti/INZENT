import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, encryptFor, orgWithKeyedPlanner, startTestApp, type KeyedUser, type TestApp } from './support';

// FN-043: 청구 당사자 저장·자동 채움. 바뀐 행만 쓰고(서명 유지), 다른 사람이 되면 옛 값을 남기지 않는다
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let P: KeyedUser;
let Q: KeyedUser;
let child: string;
let father: string;
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const customer = async (fields: object, token = P.token) => (await call('POST', '/customers', token, { fields })).json().id as string;
const claim = async (over: object = {}) => {
  const r = await call('POST', '/claims', P.token, { line: 'non_life', signMode: 'in_person', insuredName: '홍아이', insuredCustomerId: child, values: { accident_detail_mode: 'attached', guardian_mode: 'joint' }, insuredIsMinor: true, ...over });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; version: number };
};
const get = async (id: string, token = P.token) => (await call('GET', `/claims/${id}/parties`, token)).json();
const put = (id: string, revision: string, items: object[], token = P.token) => call('PUT', `/claims/${id}/parties`, token, { revision, items });
const rows = async (id: string) =>
  (await t.pg.query<{ role: string; f6: string | null; b1: string | null }>(`select role::text role, rrn_front6 f6, rrn_back1 b1 from app.claim_party where claim_id = $1 order by claim_party.role`, [id])).rows;

beforeAll(async () => {
  t = await startTestApp();
  const tpl = readFileSync(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  const a = await orgWithKeyedPlanner(t, 'cp');
  ({ tenantId, ownerToken, planner: P } = a);
  Q = (await orgWithKeyedPlanner(t, 'cp-q')).planner;
  child = await customer({ name: '홍아이', birthDate: '2018-03-01', gender: 'F', rrnFront6: '180301', rrnBack1: '4', phone: '010-1111-2222' });
  father = await customer({ name: '홍아빠', birthDate: '1985-01-01', gender: 'M', rrnFront6: '850101', rrnBack1: '1', homeAddress: '서울', homeAddressDetail: '1층' });
  const rel = await call('POST', `/customers/${child}/relations`, P.token, { relatedCustomerId: father, relationCode: '부' });
  expect(rel.statusCode, rel.body).toBe(201);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('청구 당사자', () => {
  it('역할·필수(미성년이면 친권자 필수), 자동 채움은 관계에서 채우고 저장하지 않으며 주민번호를 담지 않는다', async () => {
    const c = await claim();
    const g = await get(c.id);
    expect(g.roles.filter((r: { required: boolean }) => r.required).map((r: { role: string }) => r.role).sort()).toEqual(['beneficiary', 'contractor', 'guardian_father', 'guardian_mother', 'insured']);
    expect(g).toMatchObject({ items: [], editable: true });
    const r = await call('GET', `/claims/${c.id}/party-prefill`, P.token);
    expect(r.headers['cache-control']).toBe('no-store');
    const by = Object.fromEntries(r.json().items.map((x: { role: string }) => [x.role, x]));
    expect(by.insured).toMatchObject({ customerId: child, name: '홍아이', phone: '01011112222', relationCode: '본인' });
    expect(by.guardian_father).toMatchObject({ customerId: father, name: '홍아빠', address: '서울 1층', relationCode: '부' });
    expect(by.contractor).toMatchObject({ sameAsRole: 'insured', name: null });
    expect(r.json().notices.map((x: { role: string }) => x.role)).toEqual(['guardian_mother']);
    expect(r.body).not.toMatch(/180301|850101|rrn/);
    expect((await get(c.id)).items).toEqual([]);
  });

  it('저장: 고객을 고르면 주민번호 앞자리를 서버가 복사, 다른 사람으로 바꾸면 남지 않는다', async () => {
    const c = await claim();
    const r = await put(c.id, (await get(c.id)).revision, [
      { role: 'insured', customerId: child, name: '홍아이' },
      { role: 'guardian_father', customerId: father, name: '홍아빠', phone: '010-9999-8888' },
      { role: 'contractor', sameAsRole: 'insured' },
    ]);
    expect(r.statusCode, r.body).toBe(200);
    expect(r.body).not.toMatch(/180301|850101/);
    expect(await rows(c.id)).toEqual([{ role: 'insured', f6: '180301', b1: '4' }, { role: 'guardian_father', f6: '850101', b1: '1' }, { role: 'contractor', f6: null, b1: null }]);
    const r2 = await put(c.id, r.json().revision, [
      { role: 'insured', customerId: child, name: '홍아이' },
      { role: 'guardian_father', name: '다른사람' },
    ]);
    expect(r2.statusCode, r2.body).toBe(200);
    expect(await rows(c.id)).toEqual([{ role: 'insured', f6: '180301', b1: '4' }, { role: 'guardian_father', f6: null, b1: null }]);
    expect((await put(c.id, r.json().revision, [])).json().error.code).toBe('version_conflict');
  });

  it('같은 내용으로 저장하면 서명이 유지되고, 바뀌면 무효가 된다(0024)', async () => {
    const c = await claim();
    const items = [{ role: 'insured', customerId: child, name: '홍아이', phone: '01011112222' }];
    const a = (await put(c.id, (await get(c.id)).revision, items)).json();
    const e = await encryptFor(t, P.token, tenantId, P.userId, new Uint8Array([1]), 7);
    const f = await call('POST', '/files', P.token, { purpose: 'signature_image', mime: 'image/png', sizeBytes: 1, cipherBytes: e.envelope.length, sha256Cipher: randomBytes(32).toString('hex'), dataKey: e.dataKey });
    await t.pg.query(
      `insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
       values ($1, $2, 'insured', '홍아이', 'in_person', $3, $4, now())`,
      [tenantId, c.id, f.json().fileId, randomBytes(32)],
    );
    const live = async () => (await t.pg.query<{ n: number }>(`select count(*)::int n from app.signature where claim_id = $1 and invalidated_at is null`, [c.id])).rows[0]!.n;
    const same = await put(c.id, a.revision, items);
    expect(same.statusCode).toBe(200);
    expect(await live()).toBe(1);
    expect((await put(c.id, same.json().revision, [{ ...items[0], phone: '01000000000' }])).statusCode).toBe(200);
    expect(await live()).toBe(0);
  });

  it('검증: 없는 역할·중복·잘못된 동일·동일에 값·이름 없음·남의 고객은 400이고 저장되지 않는다', async () => {
    const c = await claim();
    const rev = (await get(c.id)).revision;
    const others = await customer({ name: '남' }, Q.token);
    const bad: object[][] = [
      [{ role: 'vet', name: 'x' }],
      [{ role: 'insured', name: 'a' }, { role: 'insured', name: 'b' }],
      [{ role: 'contractor', sameAsRole: 'insured' }],
      [{ role: 'insured', name: 'a' }, { role: 'contractor', sameAsRole: 'beneficiary' }],
      [{ role: 'insured', name: 'a' }, { role: 'contractor', sameAsRole: 'insured', name: 'x' }],
      [{ role: 'insured', name: ' ' }],
      [{ role: 'insured', name: 'a', customerId: others }],
      [{ role: 'insured', name: 'a', phone: '12' }],
      [{ role: 'insured', name: 'a\u0000' }],
    ];
    for (const items of bad) expect((await put(c.id, rev, items)).statusCode, JSON.stringify(items)).toBe(400);
    expect((await get(c.id)).items).toEqual([]);
  });

  it('권한·잠금: 조직 owner는 403, 다른 조직 404, draft가 아니면 409', async () => {
    const c = await claim();
    const rev = (await get(c.id)).revision;
    const items = [{ role: 'insured', name: 'a' }];
    expect((await put(c.id, rev, items, ownerToken)).statusCode).toBe(403);
    expect((await put(c.id, rev, items, Q.token)).statusCode).toBe(404);
    expect((await call('GET', `/claims/${c.id}/parties`, Q.token)).statusCode).toBe(404);
    expect((await call('POST', `/claims/${c.id}/status`, P.token, { to: 'signed', version: c.version })).statusCode).toBe(200);
    expect((await put(c.id, rev, items)).json().error.code).toBe('claim_locked');
    expect(await get(c.id)).toMatchObject({ editable: false });
  });

  it('피보험자를 고객으로 고르지 않았거나 삭제됐으면 자동 채움 409', async () => {
    const a = await claim({ insuredCustomerId: null });
    expect((await call('GET', `/claims/${a.id}/party-prefill`, P.token)).json().error.code).toBe('no_insured_customer');
    const gone = await customer({ name: '김삭제' });
    const b = await claim({ insuredCustomerId: gone });
    await call('DELETE', `/customers/${gone}`, P.token);
    expect((await call('GET', `/claims/${b.id}/party-prefill`, P.token)).json().error.code).toBe('no_insured_customer');
  });
});
