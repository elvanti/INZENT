import { Writable } from 'node:stream';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CodefError, type CodefCall, type CodefClient } from '../src/adapters/codef/client';
import { b64, bearer, encryptFor, orgWithKeyedPlanner, sealForKeys, startTestApp, type KeyedUser, type TestApp } from './support';

// 미청구 조회 링크 끝-끝: 설계사 발급 → 고객(로그인 없음) 열람·생년월일 확인 → CODEF 중계(호출 상한) → 엔진 입력 암호화 제출 →
// 설계사 기기로 복호화. 결정 묶음 낙관적 잠금. CODEF 입력 값은 로그에 남지 않는다
vi.setConfig({ testTimeout: 60_000 });
const IDENTITY = '9001011234567'; // 가짜 주민번호
const PASSWORD = 'pw-SECRET-codef-1';
const logs: string[] = [];
const logStream = new Writable({
  write(chunk: Buffer, _enc, cb) {
    logs.push(chunk.toString('utf8'));
    cb();
  },
});
const codefCalls: { api: CodefCall; body: Record<string, unknown> }[] = [];
/** 보험다모아 세션정보가 실패하게 한다 */
let sessionFails = false;
const fakeCodef: CodefClient = {
  publicKey: 'PK-codef',
  async call(api, body) {
    codefCalls.push({ api, body });
    if (body.fail) throw new CodefError('http');
    if (api === 'damoaSession')
      return sessionFails
        ? { code: 'CF-12345', message: '세션 실패', extraMessage: '', data: {} }
        : { code: 'CF-00000', message: '성공', extraMessage: '', data: { commDetailParam: 'SESSION==' } };
    return { code: 'CF-00000', message: '성공', extraMessage: '', data: { api, rows: [1, 2] } };
  },
};

let t: TestApp;
let P: KeyedUser;
let ownerToken: string;
let tenantId: string;
let customerId: string;
let token: string;
const call = (method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, tok = P.fresh) =>
  t.app.inject({ method, url: `/v1${url}`, headers: bearer(tok), payload: payload as object | undefined });
const pub = (url: string, payload: unknown) =>
  t.app.inject({ method: 'POST', url: `/v1/public/unclaimed/${url}`, payload: payload as object });
/** CODEF 중계(0060): 접수(202) → 결과를 받을 때까지 relay-result 를 묻는다. 접수가 거부되면 그 응답 */
const relay = async (path: string, input: unknown, requestId: string = crypto.randomUUID(), tok = token) => {
  const s = await pub(path, { token: tok, requestId, input });
  if (s.statusCode !== 202) return s;
  for (let i = 0; i < 200; i++) {
    const r = await pub('relay-result', { token: tok, requestId });
    if (r.statusCode !== 200 || r.json().status !== 'running') return r;
    await new Promise((res) => setTimeout(res, 5));
  }
  throw new Error('relay did not finish');
};
const tokenOf = (link: string) => /#t=([A-Za-z0-9_-]{43})$/.exec(link)![1]!;
const hex = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

beforeAll(async () => {
  t = await startTestApp({ codef: fakeCodef, logStream });
  ({ planner: P, ownerToken, tenantId } = await orgWithKeyedPlanner(t, 'uc'));
  customerId = (await call('POST', '/customers', { fields: { name: '홍길동', birthDate: '1990-01-01' } })).json().id;
  for (const type of ['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation'])
    await t.pg.query(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, effective_at)
       values ($1, 'v1', sha256(convert_to($2, 'UTF8')), $3, $2, '2026-01-01')`,
      [type, `${type} 본문`, `seed:legal/${type}/v1`],
    );
}, 180_000);
afterAll(async () => {
  await t?.close();
});

describe('미청구 조회 링크', () => {
  it('발급: 생년월일 없으면 400, 링크는 #fragment 토큰, 열린 링크가 있으면 409, 남의 고객은 거부', async () => {
    const noBirth = (await call('POST', '/customers', { fields: { name: '김철수' } })).json().id;
    const nb = await call('POST', `/customers/${noBirth}/unclaimed-links`);
    expect([nb.statusCode, nb.json().error.code]).toEqual([400, 'customer_birth_date_required']);

    // 0055: 쿠폰이 없으면 보낼 수 없다. 1장 받으면 열린 링크 1개
    const nc = await call('POST', `/customers/${customerId}/unclaimed-links`);
    expect([nc.statusCode, nc.json().error.code]).toEqual([409, 'coupon_insufficient']);
    // 운영(구매 닫힘)에서는 사라는 안내를 하지 않고, 구매가 열린 개발·스테이징에서만 한다
    expect(nc.json().error.message).not.toContain('사거나');
    t.deps.couponTestCharge = true;
    try {
      const open = await call('POST', `/customers/${customerId}/unclaimed-links`);
      expect(open.json().error.message).toContain('쿠폰을 사거나');
    } finally {
      t.deps.couponTestCharge = undefined;
    }
    await t.pg.query(`insert into app.coupon_wallet (tenant_id, user_id, balance) values ($1, $2, 1)`, [tenantId, P.userId]);
    const r = await call('POST', `/customers/${customerId}/unclaimed-links`);
    expect(r.statusCode).toBe(201);
    expect((await call('GET', '/coupons')).json()).toEqual({ balance: 1, reserved: 1, pool: null, members: null, testCharge: false, devSend: false });
    expect(r.json().link.startsWith('https://app.example.com/unclaimed#t=')).toBe(true);
    expect(r.headers['cache-control']).toBe('no-store');
    token = tokenOf(r.json().link);
    const again = await call('POST', `/customers/${customerId}/unclaimed-links`);
    expect([again.statusCode, again.json().error.code]).toEqual([409, 'link_open']);

    // 같은 조직 owner(고객 담당 아님)·다른 조직 설계사
    expect([403, 404]).toContain((await call('POST', `/customers/${customerId}/unclaimed-links`, undefined, ownerToken)).statusCode);
    // 기기 키가 없는 담당자(owner 본인 고객)는 고객이 제출할 곳이 없어 발급 전에 막는다
    const ownCust = (await call('POST', '/customers', { fields: { name: '박영희', birthDate: '1980-02-02' } }, ownerToken)).json().id;
    const nk = await call('POST', `/customers/${ownCust}/unclaimed-links`, undefined, ownerToken);
    expect([nk.statusCode, nk.json().error.code]).toEqual([409, 'planner_keys_missing']);
    const { planner: Q } = await orgWithKeyedPlanner(t, 'uc2');
    expect([403, 404]).toContain((await call('POST', `/customers/${customerId}/unclaimed-links`, undefined, Q.fresh)).statusCode);
  });

  it('고객: 열람(가린 이름·CODEF 공개키) → 확인 전 중계 거부 → 틀린 생년월일 차감 → 맞으면 통과', async () => {
    const o = await pub('open', { token });
    expect(o.json()).toMatchObject({ status: 'opened', customerName: '홍**', remainingAttempts: 5, verified: false, codefPublicKey: 'PK-codef' });
    expect(o.headers['cache-control']).toBe('no-store');
    const early = await relay('medical', { identity: IDENTITY });
    expect([early.statusCode, early.json().error.code]).toEqual([400, 'link_unusable']);
    expect(codefCalls).toHaveLength(0);
    expect((await pub('verify', { token, birthDate: '1991-01-01' })).json()).toEqual({ ok: false, status: 'opened', remainingAttempts: 4 });
    expect((await pub('verify', { token, birthDate: '1990-01-01' })).json()).toMatchObject({ ok: true });
    // 확인했어도 동의서 5종에 동의하기 전에는 중계하지 않는다(0052). 링크는 닫지 않는다
    const noConsent = await relay('medical', { identity: IDENTITY });
    expect([noConsent.statusCode, noConsent.json().error.code]).toEqual([409, 'consent_required']);
    expect(codefCalls).toHaveLength(0);
  });

  it('동의: 확인한 링크에서 5종 본문을 받고, 본 묶음 그대로 동의하면 고객 동의가 유효해진다(다시 열면 consented)', async () => {
    const d = await pub('consent-documents', { token });
    expect(d.statusCode).toBe(200);
    expect(d.headers['cache-control']).toBe('no-store');
    const docs = d.json().documents as { id: string; consentType: string; body: string }[];
    expect(d.json().consented).toBe(false);
    expect(docs.map((x) => x.consentType)).toEqual(['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation']);
    expect(docs[2]!.body).toBe('sensitive 본문');
    const wrong = await pub('consent', { token, documentIds: [...docs.slice(0, 4).map((x) => x.id), crypto.randomUUID()] });
    expect([wrong.statusCode, wrong.json().error.code]).toEqual([409, 'consent_changed']);
    expect((await pub('consent', { token, documentIds: docs.map((x) => x.id) })).statusCode).toBe(204);
    expect((await pub('consent-documents', { token })).json().consented).toBe(true);
    // 설계사 쪽 동의 기록(근거 = 링크). 판정은 동의 시각(DB now())과 고정된 테스트 시계가 어긋나 여기서 보지 않는다(shared 테스트가 본다)
    const recs = (await call('GET', `/customers/${customerId}/consents`)).json().statuses as {
      consentType: string;
      recordId: string | null;
      issues: { code: string }[];
    }[];
    expect(recs.every((s) => s.recordId && s.issues.every((i) => i.code === 'granted_in_future'))).toBe(true);
    const rows = await t.pg.query<{ method: string; link: boolean }>(
      `select method, unclaimed_request_id is not null link from app.consent_record where customer_id = $1`,
      [customerId],
    );
    expect(rows.rows).toEqual(Array(5).fill({ method: 'untact_link', link: true }));
    // 모르는 토큰
    const bad = await pub('consent', { token: 'x'.repeat(43), documentIds: docs.map((x) => x.id) });
    expect([bad.statusCode, bad.json().error.code]).toEqual([400, 'link_unusable']);
  });

  it('중계: 기관 코드·조회 기간·민감상병 포함(1차·2way 모두)은 서버가 정하고 응답은 그대로, 1차 7회째는 거부', async () => {
    const r = await relay('medical', { identity: IDENTITY, organization: '9999', startDate: '19000101', type: '0', userName: '홍길동' });
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toEqual({ status: 'done', result: { code: 'CF-00000', message: '성공', extraMessage: '', data: { api: 'medical', rows: [1, 2] } } });
    // 시계 2026-11-18T10:00Z = 서울 2026-11-18
    expect(codefCalls.at(-1)).toEqual({ api: 'medical', body: { identity: IDENTITY, organization: '0020', startDate: '20211118', endDate: '20261118', type: '1', userName: '홍길동' } });

    const two = await relay('medical/2way', { is2Way: true, twoWayInfo: { jobIndex: 0 }, organization: 'x', startDate: '20200101' });
    expect(two.statusCode).toBe(200);
    // 2way 도 1차 파라미터를 다시 보내야 해서 기간을 서버가 다시 정한다(고객이 보낸 기간은 무시)
    expect(codefCalls.at(-1)!.body).toEqual({ is2Way: true, twoWayInfo: { jobIndex: 0 }, organization: '0020', startDate: '20211118', endDate: '20261118', type: '1' });

    const ins = await relay('insurance', { password: PASSWORD });
    expect([ins.statusCode, ins.json().status]).toEqual([200, 'done']);
    expect(codefCalls.at(-1)).toEqual({ api: 'insurance', body: { password: PASSWORD, organization: '0001' } });
    const reg = await relay('register/2way', { is2Way: true });
    expect([reg.statusCode, reg.json().status]).toEqual([200, 'done']);
    expect(codefCalls.at(-1)).toEqual({ api: 'register', body: { is2Way: true, organization: '0001' } });

    // 1차 상한 6회(0050): 위 1회 + 5회까지 통과, 7회째 거부
    for (let i = 0; i < 5; i++) expect((await relay('medical', {})).statusCode).toBe(200);
    const over = await relay('medical', {});
    expect([over.statusCode, over.json().error.code]).toEqual([400, 'link_unusable']);
    expect(over.headers['cache-control']).toBe('no-store');
  });

  it('보험다모아(0074): 소유자동차 1차 요청 앞에 세션을 받아 붙이고, 2way·뒤 조회는 세션 없이 기관 0003 으로 넘긴다', async () => {
    const before = codefCalls.length;
    const car = await relay('car', { userName: '홍길동', organization: '9999' });
    expect([car.statusCode, car.json().status]).toEqual([200, 'done']);
    expect(codefCalls.slice(before)).toEqual([
      { api: 'damoaSession', body: { organization: '0003', address: 'https://e-insmarket.or.kr' } },
      { api: 'car', body: { userName: '홍길동', organization: '0003', detailParam: 'SESSION==' } },
    ]);
    await relay('car/2way', { is2Way: true });
    await relay('carInfo', { detailParam: 'K1', carNo: '12가3456' });
    await relay('carFee', { detailParam: 'K2' });
    expect(codefCalls.slice(before + 2)).toEqual([
      { api: 'car', body: { is2Way: true, organization: '0003' } },
      { api: 'carInfo', body: { detailParam: 'K1', carNo: '12가3456', organization: '0003' } },
      { api: 'carFee', body: { detailParam: 'K2', organization: '0003' } },
    ]);
    // 세션을 못 받으면 소유자동차를 부르지 않고 세션 응답(오류 코드)을 넘긴다
    const n = codefCalls.length;
    sessionFails = true;
    const bad = await relay('car', {}).finally(() => (sessionFails = false));
    expect(bad.json().result.code).toBe('CF-12345');
    expect(codefCalls.slice(n).map((c) => c.api)).toEqual(['damoaSession']);
  });

  it('멱등(0060): 같은 요청 번호로 다시 접수하면 CODEF 를 다시 부르지 않고 호출 횟수도 그대로, 결과는 한 번만 받는다', async () => {
    const id = crypto.randomUUID();
    const before = codefCalls.length;
    const a = await pub('insurance/2way', { token, requestId: id, input: { is2Way: true } });
    const b = await pub('insurance/2way', { token, requestId: id, input: { is2Way: true } });
    expect([a.statusCode, b.statusCode]).toEqual([202, 202]);
    expect(b.json().requestId).toBe(id);
    const done = await relay('insurance/2way', { is2Way: true }, id);
    expect(done.json()).toMatchObject({ status: 'done' });
    expect(codefCalls.length).toBe(before + 1);
    const calls = await t.pg.query<{ c: Record<string, number> }>(`select codef_calls c from app.unclaimed_request where customer_id = $1 and status = 'opened'`, [customerId]);
    expect(calls.rows[0]!.c.insurance_2way).toBe(1);
    // 결과는 메모리에서 한 번만 넘긴다. 다시 물으면 만료(410), 다시 접수해도 CODEF 를 부르지 않는다
    const again = await pub('relay-result', { token, requestId: id });
    expect([again.statusCode, again.json().error.code]).toEqual([410, 'relay_result_gone']);
    expect((await pub('insurance/2way', { token, requestId: id, input: {} })).json()).toEqual({ requestId: id, status: 'done' });
    expect(codefCalls.length).toBe(before + 1);
    // 같은 번호를 다른 조회로 쓰거나 모르는 번호를 물으면 거부
    expect((await pub('medical/2way', { token, requestId: id, input: {} })).json().error.code).toBe('link_unusable');
    const unknown = await pub('relay-result', { token, requestId: crypto.randomUUID() });
    expect([unknown.statusCode, unknown.json().error.code]).toEqual([404, 'relay_not_found']);
  });

  it('받아 가지 않은 결과는 다른 요청이 없어도 맡긴 지 5분이 되면 그 결과만 지운다', async () => {
    // 결과마다 5분 타이머를 건다. 그 타이머를 바로 부르면, 시계를 움직이지 않아도 결과가 사라진다
    const expiries: (() => void)[] = [];
    const real = globalThis.setTimeout;
    const spy = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === 5 * 60_000) expiries.push(fn);
      return real(fn, ms);
    }) as typeof setTimeout);
    try {
      const id = crypto.randomUUID();
      expect((await pub('register', { token, requestId: id, input: {} })).statusCode).toBe(202);
      await vi.waitFor(() => expect(expiries).toHaveLength(1));
      expiries[0]!();
      const gone = await pub('relay-result', { token, requestId: id });
      expect([gone.statusCode, gone.json().error.code]).toEqual([410, 'relay_result_gone']);
    } finally {
      spy.mockRestore();
    }
  });

  it('결과를 받기 전에는 running, 응답이 오면 done(응답을 기다리는 동안 접수 요청은 바로 돌아간다)', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const saved = t.deps.codef!;
    t.deps.codef = { publicKey: saved.publicKey, call: async (api, body) => (await gate, saved.call(api, body)) };
    try {
      const id = crypto.randomUUID();
      const s = await pub('register', { token, requestId: id, input: {} });
      expect([s.statusCode, s.json()]).toEqual([202, { requestId: id, status: 'running' }]);
      expect((await pub('relay-result', { token, requestId: id })).json()).toEqual({ status: 'running' });
      release();
      // 같은 번호를 대문자로 물어도 같은 결과를 받는다(DB uuid 는 대소문자를 가리지 않는다)
      expect((await relay('register', {}, id.toUpperCase())).json()).toMatchObject({
        status: 'done',
        result: { code: 'CF-00000' },
      });
    } finally {
      t.deps.codef = saved;
    }
  });

  // 5xx 응답 code 는 errors.ts 가 internal_error 로 가린다(웹은 상태 번호로 구분). 의도한 code 는 로그의 errCode 로 남는다
  it('CODEF 오류는 502(codef_failed), CODEF 설정이 없으면 503(codef_unconfigured)', async () => {
    const f = await relay('insurance', { fail: true, password: PASSWORD });
    expect(f.statusCode).toBe(502);
    expect(f.headers['cache-control']).toBe('no-store');
    expect(f.body).not.toContain(PASSWORD);
    expect(logs.join('')).toContain('"errCode":"codef_failed"');
    const saved = t.deps.codef;
    t.deps.codef = undefined;
    try {
      const u = await relay('medical', {});
      expect(u.statusCode).toBe(503);
      expect(logs.join('')).toContain('"errCode":"codef_unconfigured"');
    } finally {
      t.deps.codef = saved;
    }
  });

  it('제출: 설계사 기기 키로 래핑한 엔진 입력 암호문 → submitted, 설계사가 암호문과 자기 기기 앞 래핑본을 받음, 이후 링크 사용 불가', async () => {
    const k = (await pub('keys', { token })).json();
    expect(k.keys).toEqual([{ deviceKeyId: P.deviceId, alg: 'hpke-p256-sha256-aes256gcm', publicKey: expect.any(String) }]);
    const input = new TextEncoder().encode(JSON.stringify({ visits: [], procedures: [], policies: [], payments: [] }));
    const { dataKey, envelope: env } = await sealForKeys(k, k.tenantId, input, 7);
    const body = { token, dataKey, file: { cipher: b64(env), sizeBytes: input.length, sha256Cipher: hex(env) } };
    const bad = await pub('submit', { ...body, file: { ...body.file, sha256Cipher: '0'.repeat(64) } });
    expect([bad.statusCode, bad.json().error.code]).toEqual([400, 'content_mismatch']);
    // 키를 받은 뒤 설계사 기기가 바뀌면(해제된 기기 앞 래핑본) 409 recipients_changed, 링크는 닫히지 않는다
    const gone = { ...dataKey, wraps: dataKey.wraps.map((w) => ({ ...w, deviceKeyId: crypto.randomUUID() })) };
    const stale = await pub('submit', { ...body, dataKey: gone });
    expect([stale.statusCode, stale.json().error.code]).toEqual([409, 'recipients_changed']);
    const s = await pub('submit', body);
    expect([s.statusCode, s.json()]).toEqual([200, { status: 'submitted' }]);
    // 0055: 고객이 조회를 끝내 제출하면 쿠폰 1장을 쓴다. 뒤 테스트가 보낼 몫을 채운다
    expect((await call('GET', '/coupons')).json()).toMatchObject({ balance: 0, reserved: 0 });
    await t.pg.query(`update app.coupon_wallet set balance = 10 where tenant_id = $1 and user_id = $2`, [tenantId, P.userId]);

    const links = await call('GET', `/customers/${customerId}/unclaimed-links`);
    expect(links.headers['cache-control']).toBe('no-store');
    const item = links.json().items[0];
    expect(item).toMatchObject({ status: 'submitted', inputFileId: expect.any(String), submittedAt: expect.any(String) });
    const content = await t.app.inject({ method: 'GET', url: `/v1/files/${item.inputFileId}/content`, headers: bearer(P.fresh) });
    expect(new Uint8Array(content.rawPayload)).toEqual(env);
    // 복호화는 설계사 브라우저가 한다(테스트에서 decryptField 는 R9 경계 밖). 이 기기 앞 래핑본이 제출한 그대로 오는지만 본다
    const key = await t.app.inject({ method: 'GET', url: `/v1/files/${item.inputFileId}/key`, headers: bearer(P.fresh) });
    expect(key.json()).toEqual({ dataKeyId: dataKey.id, alg: dataKey.wraps[0]!.alg, enc: dataKey.wraps[0]!.enc, wrappedDek: dataKey.wraps[0]!.wrappedDek });
    // 고객 상세 탭이 열 때마다 읽는 제출본 키는 로그인 때 한 2단계 인증으로 된다(5분이 지나도 다시 묻지 않는다, 2026-12-11)
    t.clock.now += 6 * 60_000;
    const later = await t.app.inject({ method: 'GET', url: `/v1/files/${item.inputFileId}/key`, headers: bearer(P.fresh) });
    expect(later.statusCode).toBe(200);
    t.clock.now -= 6 * 60_000;

    expect((await relay('insurance', {})).json().error.code).toBe('link_unusable');
    expect((await pub('submit', body)).json().error.code).toBe('link_unusable');
  });

  it('회수: 열린 링크를 회수하면 열 수 없고, 다시 회수하면 404', async () => {
    const r = await call('POST', `/customers/${customerId}/unclaimed-links`);
    const id = r.json().requestId;
    expect((await call('POST', `/unclaimed-links/${id}/revoke`)).statusCode).toBe(204);
    expect((await pub('open', { token: tokenOf(r.json().link) })).json().error.code).toBe('link_unusable');
    expect((await call('POST', `/unclaimed-links/${id}/revoke`)).statusCode).toBe(404);
  });

  it('기한이 지난 대기 링크는 목록에서 만료로 보이고 바로 다시 발급된다', async () => {
    const url = `/customers/${customerId}/unclaimed-links`;
    const id = (await call('POST', url)).json().requestId;
    await t.pg.query(
      "update app.unclaimed_request set created_at = now()-interval '4 days', expires_at=now()-interval '1 second' where id=$1",
      [id],
    );
    expect((await call('GET', url)).json().items).toContainEqual(expect.objectContaining({ id, status: 'expired' }));
    const fresh = await call('POST', url);
    expect(fresh.statusCode).toBe(201);
    await call('POST', '/unclaimed-links/' + fresh.json().requestId + '/revoke');
  });

  it('감사: 발급·회수는 누가·어느 링크인지 한 번씩 남는다(spec §4.2)', async () => {
    const r = await call('POST', `/customers/${customerId}/unclaimed-links`);
    const id = r.json().requestId;
    await call('POST', `/unclaimed-links/${id}/revoke`);
    const rows = (
      await t.pg.query<{ action: string; actor_id: string }>(
        `select action, actor_id from audit.audit_log where entity_id = $1 and action in ('unclaimed_create','unclaimed_revoke') order by id`,
        [id],
      )
    ).rows;
    expect(rows).toEqual([
      { action: 'unclaimed_create', actor_id: P.userId },
      { action: 'unclaimed_revoke', actor_id: P.userId },
    ]);
  });
});

describe('결정 묶음', () => {
  it('처음은 version 0 → 파일 등록 후 PUT 0 → 1, 같은 version 으로 다시 PUT 하면 409, 남의 용도 파일은 거부', async () => {
    const g = await call('GET', `/customers/${customerId}/unclaimed-decisions`);
    expect(g.json()).toEqual({ fileId: null, version: 0 });
    expect(g.headers['cache-control']).toBe('no-store');
    const plain = new TextEncoder().encode('{"version":1,"decisions":{}}');
    const reg = async (purpose: string, upload = true) => {
      const e = await encryptFor(t, P.fresh, tenantId, P.userId, plain, 7);
      const r = await call('POST', '/files', { purpose, mime: 'application/json', sizeBytes: plain.length, cipherBytes: e.envelope.length, sha256Cipher: hex(e.envelope), dataKey: e.dataKey });
      expect(r.statusCode).toBe(201);
      const id = r.json().fileId as string;
      if (upload) {
        const put = await t.app.inject({ method: 'PUT', url: `/v1/files/${id}/content`, headers: { ...bearer(P.fresh), 'content-type': 'application/octet-stream' }, payload: Buffer.from(e.envelope) });
        expect(put.statusCode).toBeLessThan(300);
      }
      return id;
    };
    // 등록만 하고 본문을 올리지 않은 파일로는 참조를 만들지 않는다(이후 결정을 못 연다)
    const notUploaded = await call('PUT', `/customers/${customerId}/unclaimed-decisions`, { fileId: await reg('unclaimed_decisions', false), version: 0 });
    expect([notUploaded.statusCode, notUploaded.json().error.code]).toEqual([409, 'documents_not_uploaded']);
    const fileId = await reg('unclaimed_decisions');
    const p1 = await call('PUT', `/customers/${customerId}/unclaimed-decisions`, { fileId, version: 0 });
    expect([p1.statusCode, p1.json()]).toEqual([200, { version: 1 }]);
    const stale = await call('PUT', `/customers/${customerId}/unclaimed-decisions`, { fileId, version: 0 });
    expect([stale.statusCode, stale.json().error.code]).toEqual([409, 'version_conflict']);
    const fileId2 = await reg('unclaimed_decisions');
    expect((await call('PUT', `/customers/${customerId}/unclaimed-decisions`, { fileId: fileId2, version: 1 })).json()).toEqual({ version: 2 });
    expect((await call('GET', `/customers/${customerId}/unclaimed-decisions`)).json()).toEqual({ fileId: fileId2, version: 2 });

    const other = await reg('claim_attachment');
    const wrong = await call('PUT', `/customers/${customerId}/unclaimed-decisions`, { fileId: other, version: 2 });
    expect([wrong.statusCode, wrong.json().error.code]).toEqual([400, 'bad_file']);
  });
});

describe('누출 없음', () => {
  it('CODEF 입력 값(주민번호·비밀번호)이 로그 어디에도 없다', () => {
    const log = logs.join('');
    expect(logs.length).toBeGreaterThan(10);
    expect(log).not.toContain(IDENTITY);
    expect(log).not.toContain(PASSWORD);
    expect(log).not.toContain(token);
  });
});
