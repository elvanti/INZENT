import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { bearer, mailToken, PW, startTestApp, type TestApp } from './support';

// TASK-062: 청구 생성·수정·대상 추가·상태 전이·재청구(A03). 규칙의 최종 강제는 DB(0007·0008).
vi.setConfig({ testTimeout: 60_000 });
let t: TestApp;
type U = { userId: string; token: string };
let owner: U & { tenantId: string };
let planner: U;
let planner2: U;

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

beforeAll(async () => {
  t = await startTestApp();
  const tpl = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/non_life/v1.json', import.meta.url)), 'utf8');
  await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('non_life', 1, 'published', $1::jsonb, now())`, [tpl]);
  await t.pg.exec(`insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나손해보험', '가나'), (2, 'da', '다라손해보험', '다라'),
                     (3, 'ma', '마바손해보험', '마바'), (4, 'sa', '사아손해보험', '사아');
                   insert into ref.insurer_line (insurer_id, line, claim_fax_number, source_url, verified_at, claim_fax_mode) values
                     (1, 'non_life', '0212345678', 'https://example.com', '2026-11-01', 'fixed'), (2, 'non_life', null, null, null, 'unknown')`);
  const o = await signup('own@cl.com');
  owner = { ...o, token: await sw(o.token, o.tenantId) };
  planner = await member('p@cl.com', 'planner');
  planner2 = await member('p2@cl.com', 'planner');
}, 180_000);
afterAll(async () => {
  await t?.close();
});

const base = { signMode: 'in_person', insuredName: '홍길동', accidentType: 'disease', accidentDate: '2026-11-01', values: { accident_detail_mode: 'attached' } };
const create = (token = planner.token, body: Record<string, unknown> = {}) => call('POST', '/claims', token, { line: 'non_life', ...base, ...body });

describe('생성', () => {
  it('최신 게시 템플릿으로 draft 생성, 테넌트 번호 부여, 숨겨진 필드 값은 버림', async () => {
    const r = await create(planner.token, { values: { accident_detail_mode: 'attached', accident_place: '집' } });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: 'draft', tab: 'drafting', claimNo: 1, line: 'non_life', templateVersion: 1, ownerUserId: planner.userId, version: 1 });
    expect(r.json().values).toEqual({ accident_detail_mode: 'attached' });
  });

  it('필수값 누락·모르는 필드는 400, 게시 템플릿 없는 업권은 400', async () => {
    expect((await create(planner.token, { values: {} })).json().error.code).toBe('invalid_values');
    expect((await create(planner.token, { values: { accident_detail_mode: 'attached', nope: 1 } })).json().error.code).toBe('invalid_values');
    expect((await create(planner.token, { line: 'pet' })).json().error.code).toBe('template_unavailable');
  });

  it('새 버전 템플릿이 게시되어도 기존 청구는 생성 당시 templateVersion을 유지한다', async () => {
    const lifeV1 = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/life/v1.json', import.meta.url)), 'utf8');
    const lifeV2 = readFileSync(fileURLToPath(new URL('../../../data/claim-templates/life/v2.json', import.meta.url)), 'utf8');
    await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('life', 1, 'published', $1::jsonb, now())`, [lifeV1]);
    const oldClaim = await create(planner.token, { line: 'life', values: { accident_detail_mode: 'attached' } });
    expect(oldClaim.statusCode).toBe(201);
    expect(oldClaim.json().templateVersion).toBe(1);
    await t.pg.query(`insert into ref.claim_template (line, version, status, schema, published_at) values ('life', 2, 'published', $1::jsonb, now())`, [lifeV2]);
    const newClaim = await create(planner.token, { line: 'life', values: { claim_reasons: ['hospitalization'], accident_detail_mode: 'attached' } });
    expect(newClaim.statusCode).toBe(201);
    expect(newClaim.json().templateVersion).toBe(2);
    expect((await call('GET', `/claims/${oldClaim.json().id}`, planner.token)).json().templateVersion).toBe(1);
    const patchedOld = await call('PATCH', `/claims/${oldClaim.json().id}`, planner.token, {
      ...base,
      version: oldClaim.json().version,
      insuredName: '박구버전',
    });
    expect(patchedOld.statusCode).toBe(200);
    expect(patchedOld.json().templateVersion).toBe(1);
  });
});

describe('대상 보험사·수정·상태 전이', () => {
  let id: string;
  let version: number;
  const get = async () => (await call('GET', `/claims/${id}`, planner.token)).json();

  it('대상 1~3사: 팩스번호는 작성 시점 스냅숏, 중복·4곳은 400', async () => {
    id = (await create()).json().id;
    const r = await call('PUT', `/claims/${id}/targets`, planner.token, { targets: [{ insurerId: 1 }, { insurerId: 2, isGroupInsurance: true }] });
    expect(r.statusCode).toBe(200);
    expect(r.json().targets).toEqual([
      { seq: 1, insurerId: 1, insurerName: '가나', faxNumber: '0212345678', isGroupInsurance: false, status: 'pending', formLayoutId: null },
      { seq: 2, insurerId: 2, insurerName: '다라', faxNumber: null, isGroupInsurance: true, status: 'pending', formLayoutId: null },
    ]);
    expect((await call('PUT', `/claims/${id}/targets`, planner.token, { targets: [{ insurerId: 1 }, { insurerId: 1 }] })).statusCode).toBe(400);
    expect((await call('PUT', `/claims/${id}/targets`, planner.token, { targets: [1, 2, 3, 4].map((insurerId) => ({ insurerId })) })).statusCode).toBe(400);
    version = (await get()).version;
  });

  it('수정은 version 일치 시에만(낡으면 409)', async () => {
    const r = await call('PATCH', `/claims/${id}`, planner.token, { ...base, version, insuredName: '홍길순' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ insuredName: '홍길순', version: version + 1 });
    expect((await call('PATCH', `/claims/${id}`, planner.token, { ...base, version })).json().error.code).toBe('version_conflict');
    version += 1;
  });

  it('필수 서명이 없으면 완료할 수 없고 서명 대기 중에는 내용 잠금(409), revertToDraft로 되돌리며 수정, 표에 없는 전이는 409', async () => {
    const incomplete = await call('POST', `/claims/${id}/status`, planner.token, { to: 'signed', version });
    expect(incomplete.json().error.code).toBe('signatures_missing');
    const s = await call('POST', `/claims/${id}/status`, planner.token, { to: 'awaiting_signature', version });
    expect(s.json()).toMatchObject({ status: 'awaiting_signature' });
    version = s.json().version;
    expect((await call('PATCH', `/claims/${id}`, planner.token, { ...base, version })).json().error.code).toBe('claim_locked');
    expect((await call('PUT', `/claims/${id}/targets`, planner.token, { targets: [{ insurerId: 3 }] })).json().error.code).toBe('claim_locked');
    const r = await call('PATCH', `/claims/${id}`, planner.token, { ...base, version, revertToDraft: true, insuredName: '홍길동' });
    expect(r.json()).toMatchObject({ status: 'draft', insuredName: '홍길동' });
    version = r.json().version;
    expect((await call('POST', `/claims/${id}/status`, planner.token, { to: 'sending', version })).json().error.code).toBe('mfa_required');
    expect((await call('POST', `/claims/${id}/status`, owner.token, { to: 'canceled', version })).statusCode).toBe(403); // owner는 열람만
    const c = await call('POST', `/claims/${id}/status`, planner.token, { to: 'canceled', version });
    expect(c.json()).toMatchObject({ status: 'canceled', tab: null });
    expect((await call('POST', `/claims/${id}/status`, planner.token, { to: 'draft', version: c.json().version })).json().error.code).toBe('illegal_transition');
  });
});

describe('재청구·목록·가시성·삭제', () => {
  it('청구 완료(sent) 건만 재청구: 내용·대상 복제, 새 번호, source=reclaim', async () => {
    const o = (await create()).json();
    await call('PUT', `/claims/${o.id}/targets`, planner.token, { targets: [{ insurerId: 1 }] });
    expect((await call('POST', `/claims/${o.id}/reclaim`, planner.token)).json().error.code).toBe('not_reclaimable');
    // 전송 완료까지의 전체 흐름(서명·문서·전송)은 아직 API가 없어 DB에서 상태만 옮긴다(테스트 전용)
    await t.pg.exec(`alter table app.claim disable trigger claim_before_update; update app.claim set status = 'sent' where id = '${o.id}';
                     alter table app.claim enable trigger claim_before_update`);
    const r = await call('POST', `/claims/${o.id}/reclaim`, planner.token);
    expect(r.statusCode).toBe(201);
    expect(r.json()).toMatchObject({ status: 'draft', source: 'reclaim', reclaimOfId: o.id, insuredName: '홍길동' });
    expect(r.json().claimNo).toBeGreaterThan(o.claimNo);
    expect(r.json().targets.map((x: { insurerId: number }) => x.insurerId)).toEqual([1]);
    const done = await call('GET', '/claims?tab=completed', planner.token);
    expect(done.json().items.map((x: { id: string }) => x.id)).toEqual([o.id]);
  });

  it('목록: 탭 필터·페이지는 SQL 에서 — total 은 탭 전체 건수, 최근 작성순', async () => {
    const list = async (qs: string) => (await call('GET', `/claims?${qs}`, planner.token)).json() as { items: { id: string; tab: string }[]; total: number };
    const all = await list('limit=100');
    const drafting = all.items.filter((x) => x.tab === 'drafting');
    expect(drafting.length).toBeGreaterThan(1);
    const page = await list('tab=drafting&limit=1&offset=1');
    expect(page.total).toBe(drafting.length);
    expect(page.items.map((x) => x.id)).toEqual([drafting[1]!.id]);
    expect((await list(`tab=drafting&offset=${drafting.length}`)).items).toEqual([]);
    expect((await list('limit=1')).total).toBe(all.total);
  });

  it('목록: 이름 검색(초성)·업권·보험사 거르기·정렬, 탭별 건수는 탭 말고 다른 조건만 적용', async () => {
    type Item = { id: string; insuredName: string; line: string; tab: string | null; insurerNames: string[]; channel: string | null; createdAt: string };
    type List = { items: Item[]; total: number; tabCounts: Record<string, number> };
    const list = async (qs: string) => (await call('GET', `/claims?${qs}`, planner.token)).json() as List;
    const a = (await create(planner.token, { insuredName: '목록가' })).json();
    const b = (await create(planner.token, { insuredName: '목록나' })).json();
    await call('PUT', `/claims/${a.id}/targets`, planner.token, { targets: [{ insurerId: 2 }, { insurerId: 1 }] });
    await call('PUT', `/claims/${b.id}/targets`, planner.token, { targets: [{ insurerId: 3 }] });

    const found = await list(`q=${encodeURIComponent('ㅁㄹ')}&sort=name&dir=asc`);
    expect(found.items.map((x) => x.insuredName)).toEqual(['목록가', '목록나']);
    expect(found.items[0]).toMatchObject({ insurerNames: ['다라', '가나'], channel: null });
    expect(found.tabCounts).toMatchObject({ all: 2, drafting: 2, completed: 0 });
    expect((await list(`q=${encodeURIComponent('목록')}&sort=name&dir=desc&limit=1`)).items.map((x) => x.insuredName)).toEqual(['목록나']);
    expect((await list(`q=${encodeURIComponent('목록')}&tab=completed`)).total).toBe(0);

    expect((await list('insurerId=3')).items.map((x) => x.id)).toEqual([b.id]);
    expect((await list('line=life')).items.every((x) => x.line === 'life')).toBe(true);
    const all = await list('limit=100');
    expect(all.tabCounts.all).toBe(all.total);
    expect(all.tabCounts.drafting).toBe(all.items.filter((x) => x.tab === 'drafting').length);
    const byDate = all.items.map((x) => x.createdAt);
    expect(byDate).toEqual([...byDate].sort().reverse());
  });

  it('목록 진행 상황(첨부 수·서명 링크 만료·실패 보험사·팩스 결과)·상태별 건수·청구일 거르기, 급한 일', async () => {
    type Item = {
      id: string;
      attachmentCount: number;
      signExpiresAt: string | null;
      failedInsurerNames: string[];
      faxResultCode: number | null;
      failedAt: string | null;
    };
    type List = { items: Item[]; total: number; tabCounts: Record<string, number>; statusCounts: Record<string, number> };
    const list = async (qs: string) => (await call('GET', `/claims?${qs}`, planner.token)).json() as List;
    const urgent = async (token = planner.token) => (await call('GET', '/claims/urgent', token)).json() as { items: Item[]; max: number };
    const failed = (await create(planner.token, { insuredName: '진행실패' })).json();
    const waiting = (await create(planner.token, { insuredName: '진행대기' })).json();
    const later = (await create(planner.token, { insuredName: '진행나중' })).json();
    const old = (await create(planner.token, { insuredName: '진행옛날' })).json();
    await call('PUT', `/claims/${failed.id}/targets`, planner.token, { targets: [{ insurerId: 1 }, { insurerId: 2 }] });
    // 전송·첨부는 문서·파일이 있어야 해서 테스트에서는 참조 검사를 끄고 행만 넣는다
    await t.pg.exec(`set session_replication_role = replica;
      update app.claim set status = 'partially_failed' where id = '${failed.id}';
      update app.claim set status = 'awaiting_signature' where id in ('${waiting.id}', '${later.id}');
      update app.claim set created_at = now() - interval '40 days' where id = '${old.id}';
      update app.claim_target set status = case seq when 1 then 'failed'::app.target_status else 'delivered'::app.target_status end
        where claim_id = '${failed.id}';
      insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, status, recorded_by_user_id, completed_at, vendor_result_code)
        select tenant_id, id, gen_random_uuid(), 'popbill_fax', 'progress-' || seq || '-' || substr(md5(id::text), 1, 8), 'failed', '${planner.userId}',
               now() - (seq || ' hours')::interval, 500 + seq * 4
          from app.claim_target where claim_id = '${failed.id}';
      insert into app.claim_attachment (tenant_id, claim_id, file_id, page_order, uploaded_by, deleted_at) values
        ('${owner.tenantId}', '${failed.id}', gen_random_uuid(), 1, 'planner', null),
        ('${owner.tenantId}', '${failed.id}', gen_random_uuid(), 2, 'planner', null),
        ('${owner.tenantId}', '${failed.id}', gen_random_uuid(), 3, 'planner', now());
      insert into app.signature_request (tenant_id, claim_id, token_hash, expires_at, status, roles, created_by) values
        ('${owner.tenantId}', '${waiting.id}', '\\x${'ab'.repeat(32)}', now() + interval '3 hours', 'pending', '{insured}', '${planner.userId}'),
        ('${owner.tenantId}', '${later.id}', '\\x${'cd'.repeat(32)}', now() + interval '5 days', 'opened', '{insured}', '${planner.userId}');
      set session_replication_role = default;`);

    const all = await list('limit=100');
    const byId = new Map(all.items.map((x) => [x.id, x]));
    expect(byId.get(failed.id)).toMatchObject({ attachmentCount: 2, failedInsurerNames: ['가나'], faxResultCode: 504, signExpiresAt: null });
    expect(byId.get(failed.id)!.failedAt).toMatch(/Z$/);
    expect(byId.get(waiting.id)).toMatchObject({ attachmentCount: 0, failedInsurerNames: [], faxResultCode: null, failedAt: null });
    expect(byId.get(waiting.id)!.signExpiresAt).toMatch(/Z$/);
    expect(all.statusCounts.partially_failed).toBe(1);
    expect(all.statusCounts.awaiting_signature).toBe(all.tabCounts.untact);
    expect(Object.values(all.statusCounts).reduce((a, b) => a + b, 0)).toBe(all.tabCounts.all);

    const recent = await list('days=30&limit=100');
    expect(recent.items.map((x) => x.id)).not.toContain(old.id);
    expect(recent.tabCounts.all).toBe(all.tabCounts.all! - 1);
    expect((await list(`days=30&q=${encodeURIComponent('진행옛날')}`)).total).toBe(0);

    // 실패가 먼저, 서명 링크는 하루 안에 끝나는 것만(5일 남은 것은 아직 급하지 않다)
    const u = await urgent();
    expect(u.items.map((x) => x.id)).toEqual([failed.id, waiting.id]);
    expect(u.max).toBe(10);
    expect((await urgent(planner2.token)).items).toEqual([]);
  });

  it('다른 planner는 못 보고(404·목록 0), owner는 본다', async () => {
    const id = (await create()).json().id;
    expect((await call('GET', `/claims/${id}`, planner2.token)).statusCode).toBe(404);
    expect((await call('GET', '/claims', planner2.token)).json().total).toBe(0);
    expect((await call('GET', `/claims/${id}`, owner.token)).statusCode).toBe(200);
  });

  it('메모·지급액(FN-064): 메모는 상태와 무관, 지급액은 보낸 뒤에만, version·권한·빈 요청', async () => {
    const c = (await create()).json();
    const put = (body: object, token = planner.token) => call('PUT', `/claims/${c.id}/notes`, token, body);
    const m = await put({ version: c.version, memo: '  통화함  ' });
    expect(m.json()).toMatchObject({ memo: '통화함', paidAmountKrw: null, paidAt: null });
    const v = m.json().version as number;
    expect((await put({ version: c.version, memo: 'x' })).json().error.code).toBe('version_conflict');
    expect((await put({ version: v, paidAmountKrw: 1000 })).json().error.code).toBe('paid_before_sent');
    expect((await put({ version: v })).json().error.code).toBe('nothing_to_write');
    expect((await put({ version: v, memo: 'x' }, planner2.token)).statusCode).toBe(404);
    expect((await put({ version: v, memo: 'x' }, owner.token)).statusCode).toBe(403);
    await t.pg.exec(`alter table app.claim disable trigger claim_before_update; update app.claim set status = 'sent' where id = '${c.id}';
                     alter table app.claim enable trigger claim_before_update`);
    const cur = (await call('GET', `/claims/${c.id}`, planner.token)).json();
    expect((await put({ version: cur.version, paidAt: '2026-02-30' })).json().error.code).toBe('invalid_notes');
    const p = await put({ version: cur.version, paidAmountKrw: 3_000_000_000, paidAt: '2026-11-24' });
    expect(p.json()).toMatchObject({ memo: '통화함', paidAmountKrw: 3_000_000_000, paidAt: '2026-11-24', status: 'sent' });
    const z = await put({ version: p.json().version, memo: '', paidAmountKrw: null, paidAt: null });
    expect(z.json()).toMatchObject({ memo: null, paidAmountKrw: null, paidAt: null });
  });

  it('삭제하면 열린 서명 링크를 회수한다(끝난 링크는 그대로), 메모 NUL·이상한 날짜는 400', async () => {
    const c = (await create()).json();
    for (const bad of [{ memo: 'a\u0000b' }, { paidAt: '0000-01-01' }])
      expect((await call('PUT', `/claims/${c.id}/notes`, planner.token, { version: c.version, ...bad })).statusCode).toBe(400);
    for (const [i, st] of ['pending', 'expired'].entries())
      await t.pg.query(
        `insert into app.signature_request (tenant_id, claim_id, token_hash, expires_at, status, roles, created_by)
         values ($1, $2, $3, now() + interval '1 day', $4::app.sigreq_status, '{insured}', $5)`,
        [owner.tenantId, c.id, new Uint8Array(32).fill(200 + i), st, planner.userId],
      );
    expect((await call('DELETE', `/claims/${c.id}`, planner.token)).statusCode).toBe(204);
    const rows = (await t.pg.query<{ s: string }>(`select status::text s from app.signature_request where claim_id = $1 order by s`, [c.id])).rows;
    expect(rows.map((x) => x.s)).toEqual(['expired', 'revoked']);
  });

  it('삭제는 soft(감사 기록), 이후 404', async () => {
    const id = (await create()).json().id;
    expect((await call('DELETE', `/claims/${id}`, planner.token)).statusCode).toBe(204);
    expect((await call('GET', `/claims/${id}`, planner.token)).statusCode).toBe(404);
    expect((await t.pg.query(`select 1 from audit.audit_log where action = 'delete' and entity_id = $1`, [id])).rows).toHaveLength(1);
  });
});

it('DB 게시본으로 작성하고 구버전 초안과 배치는 유지하며 재청구만 새 양식에서 검토한다', async () => {
  const original = (await create()).json();
  const layout = async (tid: string, version: number) => {
    const r = await t.pg.query<{ id: string }>(
      `insert into ref.claim_form_layout(template_id,insurer_id,version,status,field_map)
      values ($1,1,$2,'published','[]'::jsonb) returning id`,
      [tid, version],
    );
    return r.rows[0]!.id;
  };
  const pinned = await layout(original.templateId, 1);
  const path = '/claims/' + original.id;
  const targets = await call('PUT', path + '/targets', planner.token, { targets: [{ insurerId: 1 }] });
  expect(targets.json().targets[0].formLayoutId).toBe(pinned);
  const newSchema = { ...original.templateSchema, version: 19, title: '새 청구서' };
  const next = (
    await t.pg.query<{ id: string }>(
      `insert into ref.claim_template(line,version,status,schema,published_at)
    values('non_life',19,'published',$1::jsonb,now()) returning id`,
      [JSON.stringify(newSchema)],
    )
  ).rows[0]!.id;
  const latest = await layout(next, 1);
  await t.pg.query("update ref.claim_form_layout set status='retired' where id=$1", [pinned]);
  await t.pg.query("update ref.claim_template set status='retired' where id=$1", [original.templateId]);
  const options = await call('GET', '/claim-templates', planner.token);
  expect(options.statusCode, options.body).toBe(200);
  expect(options.json().items.filter((x: { line: string }) => x.line === 'non_life')).toEqual([
    { line: 'non_life', version: 19, schema: newSchema },
  ]);
  expect((await create(planner.token, { templateVersion: 1 })).json().error.code).toBe('template_changed');
  const newClaim = await create(planner.token, { templateVersion: 19 });
  expect(newClaim.json()).toMatchObject({ templateVersion: 19, templateSchema: newSchema });
  expect((await call('GET', path, planner.token)).json().templateSchema).toEqual(original.templateSchema);
  const addr = '/claim-form-layouts/' + pinned;
  expect((await call('GET', addr, planner.token)).statusCode).toBe(200);
  expect((await call('GET', addr, planner2.token)).statusCode).toBe(404);
  await t.pg.exec(
    `set session_replication_role = replica; update app.claim set status='sent' where id='${original.id}'; reset session_replication_role;`,
  );
  const copy = await call('POST', path + '/reclaim', planner.token);
  expect(copy.statusCode, copy.body).toBe(201);
  const c = copy.json();
  expect(c).toMatchObject({ templateId: next, templateReviewRequired: true, targets: [{ formLayoutId: latest }] });
  const cannot = await call('POST', '/claims/' + c.id + '/status', planner.token, { to: 'signed', version: c.version });
  expect(cannot.json().error.code).toBe('template_review_required');
  const checked = await call('PATCH', '/claims/' + c.id, planner.token, { ...base, version: c.version });
  expect(checked.json()).toMatchObject({ templateReviewRequired: false, templateVersion: 19 });
});
