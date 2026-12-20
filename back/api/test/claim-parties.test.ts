import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { addTestTarget, bearer, encryptFor, mailToken, orgWithKeyedPlanner, PW, startTestApp, type KeyedUser, type TestApp } from './support';

// FN-043: 청구 당사자 저장·자동 채움. 바뀐 행만 쓰고(서명 유지), 다른 사람이 되면 옛 값을 남기지 않는다
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
let tenantId: string;
let ownerToken: string;
let adminToken: string;
let assistantToken: string;
let P: KeyedUser;
let Q: KeyedUser;
let child: string;
let father: string;
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, token: string, payload?: unknown) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(token), payload: payload as object | undefined });
const customer = async (fields: object, token = P.token) => {
  const r = await call('POST', '/customers', token, { fields });
  expect(r.statusCode, r.body).toBe(201);
  return r.json().id as string;
};
const claim = async (over: object = {}) => {
  const r = await call('POST', '/claims', P.token, {
    line: 'non_life',
    signMode: 'in_person',
    insuredName: '홍아이',
    insuredCustomerId: child,
    values: { accident_detail_mode: 'attached', guardian_mode: 'joint' },
    insuredIsMinor: true,
    ...over,
  });
  expect(r.statusCode, r.body).toBe(201);
  return r.json() as { id: string; version: number };
};
const get = async (id: string, token = P.token) => (await call('GET', `/claims/${id}/parties`, token)).json();
const put = (id: string, revision: string, items: object[], token = P.token) =>
  call('PUT', `/claims/${id}/parties`, token, { revision, items });
const rows = async (id: string) =>
  (
    await t.pg.query<{ role: string; f6: string | null; b1: string | null }>(
      `select role::text role, rrn_front6 f6, rrn_back1 b1 from app.claim_party where claim_id = $1 order by claim_party.role`,
      [id],
    )
  ).rows;

async function inviteMember(email: string, role: 'admin' | 'assistant'): Promise<string> {
  const inv = await call('POST', '/tenant/invitations', ownerToken, { email, role });
  expect(inv.statusCode, inv.body).toBe(201);
  const tok = mailToken(t.mails.at(-1)!);
  const s = await t.app.inject({ method: 'POST', url: '/v1/auth/signup', payload: { email, password: PW, name: email } });
  expect(s.statusCode, s.body).toBe(201);
  const l = await t.app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: PW } });
  let access = l.json().accessToken as string;
  const acc = await call('POST', '/auth/invitations/accept', access, { token: tok });
  expect(acc.statusCode, acc.body).toBe(200);
  access = (await call('POST', '/me/active-tenant', access, { tenantId })).json().accessToken as string;
  return access;
}

beforeAll(async () => {
  t = await startTestApp();
  const nonLifeTpl = readFileSync(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url), 'utf8');
  const lifeTpl = readFileSync(new URL('../../../data/claim-templates/life/v2.json', import.meta.url), 'utf8');
  await t.pg.query(
    `insert into ref.claim_template (line, version, status, schema, published_at)
     values ('non_life', 1, 'published', $1::jsonb, now()), ('life', 2, 'published', $2::jsonb, now())`,
    [nonLifeTpl, lifeTpl],
  );
  const a = await orgWithKeyedPlanner(t, 'cp');
  ({ tenantId, ownerToken, planner: P } = a);
  adminToken = await inviteMember('adm-cp@k.com', 'admin');
  assistantToken = await inviteMember('as-cp@k.com', 'assistant');
  Q = (await orgWithKeyedPlanner(t, 'cp-q')).planner;
  child = await customer({
    name: '홍아이',
    birthDate: '2018-03-01',
    gender: 'F',
    rrnFront6: '180301',
    rrnBack1: '4',
    phone: '010-1111-2222',
  });
  father = await customer({
    name: '홍아빠',
    birthDate: '1985-01-01',
    gender: 'M',
    rrnFront6: '850101',
    rrnBack1: '1',
    homeAddress: '서울',
    homeAddressDetail: '1층',
  });
  const rel = await call('POST', `/customers/${child}/relations`, P.token, {
    relatedCustomerId: father,
    relationCode: '부',
  });
  expect(rel.statusCode, rel.body).toBe(201);
}, 240_000);
afterAll(async () => {
  await t?.close();
});

describe('청구 당사자', () => {
  it('역할·필수(미성년이면 친권자 필수), 자동 채움은 관계에서 채우고 저장하지 않으며 주민번호를 담지 않는다', async () => {
    const c = await claim();
    const gRes = await call('GET', `/claims/${c.id}/parties`, P.token);
    expect(gRes.statusCode).toBe(200);
    expect(gRes.headers['cache-control']).toBe('no-store');
    const g = gRes.json();
    expect(
      g.roles
        .filter((r: { required: boolean }) => r.required)
        .map((r: { role: string }) => r.role)
        .sort(),
    ).toEqual(['beneficiary', 'contractor', 'guardian_father', 'guardian_mother', 'insured']);
    expect(g).toMatchObject({ items: [], editable: true });
    const r = await call('GET', `/claims/${c.id}/party-prefill`, P.token);
    expect(r.headers['cache-control']).toBe('no-store');
    const by = Object.fromEntries(r.json().items.map((x: { role: string }) => [x.role, x]));
    expect(by.insured).toMatchObject({ customerId: child, name: '홍아이', phone: '01011112222', relationCode: '본인' });
    expect(by.guardian_father).toMatchObject({
      customerId: father,
      name: '홍아빠',
      address: '서울 1층',
      relationCode: '부',
    });
    expect(by.contractor).toMatchObject({ sameAsRole: 'insured', name: null });
    expect(r.json().notices.map((x: { role: string }) => x.role)).toEqual(['guardian_mother']);
    expect(r.body).not.toMatch(/180301|850101|rrn/);
    expect((await get(c.id)).items).toEqual([]);
  });

  it('자동 채움 장문 고객 필드(직업·직장·주소)는 PartyIn 상한에 맞게 잘려 그대로 저장된다', async () => {
    const longCust = await customer({
      name: '김장문',
      jobText: '직'.repeat(130),
      workplaceName: '회'.repeat(130),
      homeAddress: '주'.repeat(200),
      homeAddressDetail: '상'.repeat(200),
    });
    const c = await claim({ insuredCustomerId: longCust, insuredIsMinor: false, values: { accident_detail_mode: 'attached' } });
    const prefill = await call('GET', `/claims/${c.id}/party-prefill`, P.token);
    expect(prefill.statusCode, prefill.body).toBe(200);
    const ins = prefill.json().items.find((x: { role: string }) => x.role === 'insured');
    expect(ins.jobText).toHaveLength(100);
    expect(ins.workplace).toHaveLength(100);
    expect(ins.address).toHaveLength(300);
    const saved = await put(c.id, (await get(c.id)).revision, prefill.json().items);
    expect(saved.statusCode, saved.body).toBe(200);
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
    expect(await rows(c.id)).toEqual([
      { role: 'insured', f6: '180301', b1: '4' },
      { role: 'guardian_father', f6: '850101', b1: '1' },
      { role: 'contractor', f6: null, b1: null },
    ]);
    const r2 = await put(c.id, r.json().revision, [
      { role: 'insured', customerId: child, name: '홍아이' },
      { role: 'guardian_father', name: '다른사람' },
    ]);
    expect(r2.statusCode, r2.body).toBe(200);
    expect(await rows(c.id)).toEqual([
      { role: 'insured', f6: '180301', b1: '4' },
      { role: 'guardian_father', f6: null, b1: null },
    ]);
    expect((await put(c.id, r.json().revision, [])).json().error.code).toBe('version_conflict');
  });

  it('같은 내용(하이픈·공백 전화번호, 빈 문자열 포함)으로 저장하면 서명이 유지되고, 바뀌면 무효가 된다(0024)', async () => {
    const c = await claim();
    const items = [{ role: 'insured', customerId: child, name: '홍아이', phone: '01011112222' }];
    const a = (await put(c.id, (await get(c.id)).revision, items)).json();
    const e = await encryptFor(t, P.token, tenantId, P.userId, new Uint8Array([1]), 7);
    const f = await call('POST', '/files', P.token, {
      purpose: 'signature_image',
      mime: 'image/png',
      sizeBytes: 1,
      cipherBytes: e.envelope.length,
      sha256Cipher: randomBytes(32).toString('hex'),
      dataKey: e.dataKey,
    });
    await t.pg.query(
      `insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
       values ($1, $2, 'insured', '홍아이', 'in_person', $3, $4, now())`,
      [tenantId, c.id, f.json().fileId, randomBytes(32)],
    );
    const live = async () =>
      (
        await t.pg.query<{ n: number }>(
          `select count(*)::int n from app.signature where claim_id = $1 and invalidated_at is null`,
          [c.id],
        )
      ).rows[0]!.n;
    const same = await put(c.id, a.revision, items);
    expect(same.statusCode).toBe(200);
    expect(await live()).toBe(1);
    const sameFormatted = await put(c.id, same.json().revision, [
      { ...items[0], phone: '010 - 1111 - 2222', jobText: '  ' },
    ]);
    expect(sameFormatted.statusCode).toBe(200);
    expect(await live()).toBe(1);
    expect((await put(c.id, sameFormatted.json().revision, [{ ...items[0], phone: '01000000000' }])).statusCode).toBe(
      200,
    );
    expect(await live()).toBe(0);
  });

  it('검증: 없는 역할·중복·잘못된 동일·동일에 값·이름 없음·남의 고객·life 연쇄 sameAsRole은 400이고 저장되지 않는다', async () => {
    const c = await claim();
    const rev = (await get(c.id)).revision;
    const others = await customer({ name: '남' }, Q.token);
    const bad: object[][] = [
      [{ role: 'vet', name: 'x' }],
      [
        { role: 'insured', name: 'a' },
        { role: 'insured', name: 'b' },
      ],
      [{ role: 'contractor', sameAsRole: 'insured' }],
      [
        { role: 'insured', name: 'a' },
        { role: 'contractor', sameAsRole: 'beneficiary' },
      ],
      [
        { role: 'insured', name: 'a' },
        { role: 'contractor', sameAsRole: 'insured', name: 'x' },
      ],
      [{ role: 'insured', name: ' ' }],
      [{ role: 'insured', name: 'a', customerId: others }],
      [{ role: 'insured', name: 'a', phone: '12' }],
      [{ role: 'insured', name: 'a', phone: '없음' }],
      [{ role: 'insured', name: 'a', phone: '---' }],
      [{ role: 'insured', name: 'a', phone: 'abc01012345678' }],
      [{ role: 'insured', name: 'a\u0000' }],
    ];
    for (const items of bad) expect((await put(c.id, rev, items)).statusCode, JSON.stringify(items)).toBe(400);
    expect((await get(c.id)).items).toEqual([]);

    const life = await claim({
      line: 'life',
      insuredCustomerId: null,
      insuredIsMinor: false,
      values: { claim_reasons: ['hospitalization'], accident_detail_mode: 'attached' },
    });
    const lifeRev = (await get(life.id)).revision;
    const chained = await put(life.id, lifeRev, [
      { role: 'insured', name: '홍길동' },
      { role: 'beneficiary', sameAsRole: 'insured' },
      { role: 'claimant', sameAsRole: 'beneficiary' },
    ]);
    expect(chained.statusCode, chained.body).toBe(400);
    expect(chained.json().error.code).toBe('invalid_party');
    const direct = await put(life.id, lifeRev, [
      { role: 'insured', name: '홍길동' },
      { role: 'beneficiary', sameAsRole: 'insured' },
      { role: 'claimant', sameAsRole: 'insured' },
    ]);
    expect(direct.statusCode, direct.body).toBe(200);
  });

  it('권한·잠금: owner·admin은 editable:false·403, 미배정 assistant·다른 조직 404, draft가 아니면 409', async () => {
    const c = await claim();
    const rev = (await get(c.id)).revision;
    const items = [{ role: 'insured', name: 'a' }];
    for (const tok of [ownerToken, adminToken]) {
      expect(await get(c.id, tok)).toMatchObject({ editable: false });
      expect((await put(c.id, rev, items, tok)).statusCode).toBe(403);
    }
    for (const tok of [assistantToken, Q.token]) {
      expect((await call('GET', `/claims/${c.id}/parties`, tok)).statusCode).toBe(404);
      expect((await put(c.id, rev, items, tok)).statusCode).toBe(404);
    }
    await addTestTarget(t, c.id);
    expect((await call('POST', `/claims/${c.id}/status`, P.token, { to: 'awaiting_signature', version: c.version })).statusCode).toBe(
      200,
    );
    expect((await put(c.id, rev, items)).json().error.code).toBe('claim_locked');
    expect(await get(c.id)).toMatchObject({ editable: false });
  });

  it('고객 미연결 미성년 청구도 친권자 필수, 기연결 고객이 삭제돼도 다른 역할 수정 가능(신규 삭제 고객 연결은 400)', async () => {
    const minorNoCustomer = await claim({
      insuredCustomerId: null,
      insuredIsMinor: true,
      values: { accident_detail_mode: 'attached', guardian_mode: 'joint' },
    });
    const g = await get(minorNoCustomer.id);
    expect(
      g.roles
        .filter((r: { required: boolean }) => r.required)
        .map((r: { role: string }) => r.role)
        .sort(),
    ).toEqual(['beneficiary', 'contractor', 'guardian_father', 'guardian_mother', 'insured']);
    const gone = await customer({ name: '김삭제후' });
    const c = await claim({ insuredCustomerId: gone });
    const saved = await put(c.id, (await get(c.id)).revision, [
      { role: 'insured', customerId: gone, name: '김삭제후' },
    ]);
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.headers['cache-control']).toBe('no-store');
    await call('DELETE', `/customers/${gone}`, P.token);
    const addOther = await put(c.id, saved.json().revision, [
      { role: 'insured', customerId: gone, name: '김삭제후' },
      { role: 'contractor', sameAsRole: 'insured' },
    ]);
    expect(addOther.statusCode, addOther.body).toBe(200);
    const linkGone = await put(c.id, addOther.json().revision, [
      { role: 'insured', customerId: gone, name: '김삭제후' },
      { role: 'contractor', customerId: gone, name: '김삭제후' },
    ]);
    expect(linkGone.statusCode, linkGone.body).toBe(400);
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
