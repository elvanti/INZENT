// 청구 서명 전 검사(0086 + API): 미성년 판정, 피보험자 변경, 대상 없는 서명, 미리보기 대조, 별도 수익자 관계, 이전 민감 값.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, previewSha, startTestApp, type KeyedUser, type TestApp } from './support';

vi.setConfig({ testTimeout: 60000 });
let t: TestApp;
let tenantId: string;
let planner: KeyedUser;
const call = (method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) =>
  t.app.inject({ method, url: '/v1' + url, headers: bearer(planner.fresh), payload });
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const idOf = (path: string) => path.split('/').pop()!;

async function attach() {
  const e = await encryptFor(t, planner.fresh, tenantId, planner.userId, new Uint8Array(100).fill(7), 7);
  const reg = await call('POST', '/files', {
    purpose: 'signature_image',
    mime: 'image/png',
    sizeBytes: 100,
    cipherBytes: e.envelope.length,
    sha256Cipher: hex(e.envelope),
    dataKey: e.dataKey,
  });
  expect(reg.statusCode).toBe(201);
  const fileId = reg.json().fileId as string;
  const up = await t.app.inject({
    method: 'PUT',
    url: '/v1/files/' + fileId + '/content',
    headers: { ...bearer(planner.fresh), 'content-type': 'application/octet-stream' },
    payload: Buffer.from(e.envelope),
  });
  expect(up.statusCode).toBe(204);
  return fileId;
}
async function customer(name: string, birthDate: string) {
  const r = await call('POST', '/customers', { fields: { name, birthDate } });
  expect(r.statusCode).toBe(201);
  return r.json().id as string;
}
async function create(body: object) {
  const r = await call('POST', '/claims', {
    line: 'non_life',
    signMode: 'in_person',
    insuredName: '가상청구',
    accidentType: 'disease',
    values: { accident_detail_mode: 'attached' },
    ...body,
  });
  expect(r.statusCode, r.json().error?.code).toBe(201);
  return '/claims/' + r.json().id;
}
async function fill(path: string) {
  const f = (await call('GET', path + '/party-prefill')).json();
  const revision = (await call('GET', path + '/parties')).json().revision;
  const r = await call('PUT', path + '/parties', { revision, items: f.items });
  expect(r.statusCode, r.json().error?.code).toBe(200);
  return r.json() as { roles: { role: string; required: boolean }[] };
}
const targets = (path: string, insurerId = 1) => call('PUT', path + '/targets', { targets: [{ insurerId }] });
const sign = async (path: string, signerName: string, partyRole = 'insured', previewSha256?: string) =>
  call('POST', path + '/signatures', {
    partyRole,
    signerName,
    imageFileId: await attach(),
    previewSha256: previewSha256 ?? (await previewSha(t, idOf(path))),
  });
const finish = async (path: string) =>
  call('POST', path + '/status', { to: 'signed', version: (await call('GET', path)).json().version });
const guardianRoles = (p: { roles: { role: string; required: boolean }[] }) =>
  p.roles.filter((x) => x.required && x.role.startsWith('guardian_')).map((x) => x.role);

beforeAll(async () => {
  t = await startTestApp();
  ({ tenantId, planner } = await orgWithKeyedPlanner(t, 'signguard'));
  const basic = readFileSync('data/claim-templates/non_life/v1.json', 'utf8');
  const life = readFileSync('data/claim-templates/life/v2.json', 'utf8');
  await t.pg.query(
    "insert into ref.claim_template(line,version,status,schema,published_at) values ('non_life',1,'published',$1::jsonb,now()),('life',2,'published',$2::jsonb,now())",
    [basic, life],
  );
  await t.pg.exec(
    "insert into ref.insurer(id,code,name,short_name) values (1,'guard_first','가상첫보험','가상첫'),(2,'guard_next','가상다음보험','가상다음')",
  );
}, 180000);
afterAll(async () => {
  await t?.close();
});

it('등록된 미성년 고객은 미성년 아님(false)을 보내도 친권 행사를 요구한다', async () => {
  const insuredCustomerId = await customer('가상미성년', '2018-03-01');
  const r = await call('POST', '/claims', {
    line: 'non_life',
    signMode: 'in_person',
    insuredCustomerId,
    insuredName: '가상미성년',
    accidentDate: '2026-11-01',
    accidentType: 'disease',
    insuredIsMinor: false,
    values: { accident_detail_mode: 'attached' },
  });
  expect(r.json().error).toMatchObject({ code: 'invalid_values', message: expect.stringContaining('guardian_mode') });
});

it('등록된 성인은 미성년(true)·공동 친권을 보내도 친권 서명 없이 완료된다', async () => {
  const insuredCustomerId = await customer('가상성인', '1990-03-01');
  const path = await create({
    insuredName: '가상성인',
    insuredCustomerId,
    insuredIsMinor: true,
    accidentDate: '2026-11-01',
    values: { guardian_mode: 'joint', accident_detail_mode: 'attached' },
  });
  await targets(path);
  expect(guardianRoles(await fill(path))).toEqual([]);
  expect((await sign(path, '가상성인')).statusCode).toBe(201);
  expect((await finish(path)).json()).toMatchObject({ status: 'signed' });
});

it('DB는 생년월일상 미성년인데 친권 행사가 없는 청구의 완료를 막는다', async () => {
  const insuredCustomerId = await customer('가상우회', '2018-04-01');
  // 생년월일을 나중에 넣어 API 판정을 비껴간 경우
  await t.pg.query('update app.customer set birth_date = null where id = $1', [insuredCustomerId]);
  const path = await create({ insuredName: '가상우회', insuredCustomerId, accidentDate: '2026-11-01', insuredIsMinor: false });
  await targets(path);
  await fill(path);
  expect((await sign(path, '가상우회')).statusCode).toBe(201);
  await t.pg.query("update app.customer set birth_date = '2018-04-01' where id = $1", [insuredCustomerId]);
  expect((await finish(path)).json().error?.code).toBe('guardian_required');
});

it('피보험자를 바꾸면 이전 피보험자 당사자 행을 지우고, 다른 고객의 당사자 행이 있으면 서명 링크를 내지 않는다', async () => {
  const first = await customer('가상처음', '1990-02-01');
  const next = await customer('가상다음', '1992-01-01');
  const path = await create({ insuredName: '가상처음', insuredCustomerId: first, signMode: 'untact' });
  await targets(path);
  await fill(path);
  const version = (await call('GET', path)).json().version;
  const r = await call('PATCH', path, {
    version,
    signMode: 'untact',
    insuredName: '가상다음',
    insuredCustomerId: next,
    accidentType: 'disease',
    values: { accident_detail_mode: 'attached' },
  });
  expect(r.statusCode, r.json().error?.code).toBe(200);
  const parties = (await call('GET', path + '/parties')).json().items as { role: string; customerId: string | null }[];
  expect(parties.find((p) => p.role === 'insured')?.customerId ?? null).not.toBe(first);
  // 당사자 행이 남아 있는 옛 상태를 만들어 발급 검사를 본다
  await t.pg.query(
    "insert into app.claim_party (tenant_id, claim_id, role, customer_id, name) values ($1,$2,'insured',$3,'가상처음') on conflict (claim_id, role) do update set customer_id = excluded.customer_id, name = excluded.name",
    [tenantId, idOf(path), first],
  );
  expect((await call('POST', path + '/signing-links', { roles: ['insured'] })).json().error?.code).toBe(
    'insured_party_mismatch',
  );
});

it('대상 보험사 없이는 대면 완료도 비대면 링크 발급도 되지 않는다', async () => {
  const insuredCustomerId = await customer('가상무대상', '1990-05-01');
  const path = await create({ insuredName: '가상무대상', insuredCustomerId });
  await fill(path);
  await sign(path, '가상무대상');
  expect((await finish(path)).json().error?.code).toBe('targets_required');
  const alt = await create({ insuredName: '가상무대상', insuredCustomerId, signMode: 'untact' });
  await fill(alt);
  expect((await call('POST', alt + '/signing-links', { roles: ['insured'] })).json().error?.code).toBe('targets_required');
  expect((await call('GET', alt)).json().status).toBe('draft');
});

it('서명 화면을 연 뒤 대상을 바꾸면 이전 미리보기의 서명은 받지 않는다', async () => {
  const insuredCustomerId = await customer('가상경합', '1990-02-02');
  const path = await create({ insuredName: '가상경합', insuredCustomerId });
  await fill(path);
  await targets(path, 1);
  const shown = await previewSha(t, idOf(path));
  await targets(path, 2);
  expect((await sign(path, '가상경합', 'insured', shown)).json().error?.code).toBe('preview_stale');
  expect((await sign(path, '가상경합')).statusCode).toBe(201);
});

it('별도 수익자를 저장했는데 수익자 관계가 본인이면 완료되지 않는다', async () => {
  const insuredCustomerId = await customer('가상생명', '1990-02-02');
  const beneficiary = await customer('가상수익', '1992-02-02');
  const path = await create({
    line: 'life',
    insuredCustomerId,
    insuredName: '가상생명',
    values: { claim_reasons: ['hospitalization'], accident_detail_mode: 'attached', beneficiary_relation: 'self' },
  });
  await targets(path);
  const revision = (await call('GET', path + '/parties')).json().revision;
  const items = [
    { role: 'insured', name: '가상생명', customerId: insuredCustomerId },
    { role: 'beneficiary', name: '가상수익', customerId: beneficiary },
    { role: 'claimant', sameAsRole: 'insured' },
  ];
  expect((await call('PUT', path + '/parties', { revision, items })).statusCode).toBe(200);
  await sign(path, '가상생명');
  await sign(path, '가상수익', 'beneficiary');
  expect((await finish(path)).json().error?.code).toBe('beneficiary_relation_mismatch');
});

it('다른 피보험자로 바꾸면서 민감 값을 보내지 않으면 이전 지급 계좌번호를 지운다', async () => {
  const a = await customer('가상첫고객', '1990-02-04');
  const b = await customer('가상둘째', '1992-03-04');
  const aNumber = await encryptFor(
    t,
    planner.fresh,
    tenantId,
    planner.userId,
    new TextEncoder().encode(JSON.stringify({ payout_account_number: '011-010-1111' })),
    ENC_FIELD_TYPE_IDS.claim_values,
  );
  const values = {
    accident_detail_mode: 'attached',
    payout_account_mode: 'direct',
    payout_bank: '가상가은행',
    payout_account_holder: '가상첫고객',
  };
  const path = await create({
    insuredCustomerId: a,
    insuredName: '가상첫고객',
    values,
    valuesEnc: b64(aNumber.envelope),
    dataKey: aNumber.dataKey,
  });
  const current = (await call('GET', path)).json();
  const update = await call('PATCH', path, {
    version: current.version,
    signMode: 'in_person',
    insuredName: '가상둘째',
    insuredCustomerId: b,
    accidentType: 'disease',
    values,
  });
  expect(update.statusCode, update.json().error?.code).toBe(200);
  const secret = (await call('GET', path + '/sensitive-values')).json();
  expect(secret.valuesEnc ?? null).toBeNull();
});
