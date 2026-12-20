import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { randomBytes } from 'node:crypto';
import {mapResult, LocalKeyProvider, memoryFaxVendor, TenantFaxVendors, type FaxVendor } from '@inzent/server-core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pollFaxOnce } from '../src/tasks/fax-poll';

// 팩스 결과 확인(fax:poll, 0047): bz_jobs 로 열린 popbill_fax 기록만 업체에 묻고 종결·결과 코드·사용량을 남긴다.
// 대상·청구 상태 집계는 DB 테스트(m9-delivery)가 검증하므로 여기서는 전송 기록만 시드로 넣는다(복제 모드 = 트리거·FK 끔)
vi.setConfig({ testTimeout: 60_000 });
let pg: PGlite;
const KEY = new LocalKeyProvider(randomBytes(32));
/** 조직 설정과 상관없이 이 업체를 쓰는 조직별 업체 묶음 */
const vendorsOf = (v: FaxVendor) => new TenantFaxVendors(KEY, () => v);
const T = '00000000-0000-4000-8000-0000000000f1';
const U = '00000000-0000-4000-8000-0000000000f2';
beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
  await pg.exec(`insert into app.tenant (id, kind, name) values ('${T}', 'solo', 'F');
    insert into app.app_user (id, email, password_hash, name) values ('${U}', 'fax@x.com', 'x', '팩스');
    insert into ref.insurer (id, code, name, short_name) values (1, 'ga', '가나', '가나')`);
  // 조직 팩스 설정(0048): 업체는 가짜라 키 값은 쓰이지 않는다
  await pg.query(
    "insert into app.tenant_fax_setting (tenant_id, link_id, secret_sealed, corp_num, sender_number, updated_by_user_id) values ($1, 'L', $2, '1234567890', '0212345678', $3)",
    [T, await vendorsOf(memoryFaxVendor().vendor).seal('fake-secret'), U],
  );
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

/** 전송 기록 하나(시드). 반환: id */
async function row(o: { requestNo: string; status: 'queued' | 'sending'; receipt?: string | null; channel?: string; ageMin?: number; corp?: string }) {
  await pg.exec('set session_replication_role = replica');
  // 기록이 가리키는 청구·대상·문서(대상 상태는 기록과 같게 — 종결 때 트리거가 대상 전이를 검사한다). 한 트랜잭션에서 두 번 바뀌는 행은
  // FK 를 다시 검사하므로 청구·보험사도 실제 행으로 둔다(청구의 양식·파일 FK 는 복제 모드라 건너뛴다)
  const tg = (
    await pg.query<{ t: string; d: string }>(
      `with c as (insert into app.claim (tenant_id, owner_user_id, created_by_user_id, claim_no, line, template_id, sign_mode, insured_name)
                  values ($1, $3, $3, (random() * 1e9)::bigint, 'non_life', gen_random_uuid(), 'in_person', '김고객') returning id),
            t as (insert into app.claim_target (tenant_id, claim_id, seq, insurer_id, status)
                  select $1, c.id, 1, 1, $2::app.target_status from c returning id)
       insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, generated_by_user_id)
         select $1, t.id, 'fax_bundle', gen_random_uuid(), 1, decode(repeat('00', 32), 'hex'), $3 from t returning claim_target_id t, id d`,
      [T, o.status, U],
    )
  ).rows[0]!;
  const r = await pg.query<{ id: string }>(
    `insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no, status, vendor_receipt_no,
                                         receiver_number, recorded_by_user_id, created_at, vendor_corp_num)
       values ($1, $8, $9, $2::app.delivery_channel, $3, $4::app.delivery_status, $5, '0212345678', $6,
               now() - make_interval(mins => $7), $10) returning id`,
    [T, o.channel ?? 'popbill_fax', o.requestNo, o.status, o.receipt ?? null, U, o.ageMin ?? 0, tg.t, tg.d, o.corp ?? null],
  );
  await pg.exec('reset session_replication_role');
  return r.rows[0]!.id;
}
const get = async (id: string) =>
  (
    await pg.query<{ status: string; receipt: string | null; code: number | null }>(
      `select status::text, vendor_receipt_no receipt, vendor_result_code code from app.claim_transmission where id = $1`,
      [id],
    )
  ).rows[0]!;
const usage = async () =>
  (await pg.query<{ k: string; qty: string }>(`select idempotency_key k, qty::text qty from app.usage_record order by 1`)).rows;

describe('fax:poll', () => {
  it('sending → 업체 결과대로 종결·결과 코드, 과금 장수는 사용량 한 번만. queued 는 접수 확인·오래되면 실패', async () => {
    const mem = memoryFaxVendor();
    const send = (requestNo: string) => mem.vendor.send({ pdf: new Uint8Array(1), fileName: 'a.pdf', receiver: '0212345678', requestNo });
    const ok = await row({ requestNo: 'poll-ok-01', status: 'sending', receipt: (await send('poll-ok-01')).receiptNo });
    const bad = await row({ requestNo: 'poll-bad-01', status: 'sending', receipt: (await send('poll-bad-01')).receiptNo });
    const wait = await row({ requestNo: 'poll-wait-01', status: 'sending', receipt: (await send('poll-wait-01')).receiptNo });
    // API 가 업체 응답을 못 받았지만 업체에는 접수돼 있다
    await send('poll-lost-01');
    const lost = await row({ requestNo: 'poll-lost-01', status: 'queued' });
    const ghostOld = await row({ requestNo: 'poll-ghost-01', status: 'queued', ageMin: 30 });
    const ghostNew = await row({ requestNo: 'poll-ghost-02', status: 'queued' });
    const manual = await row({ requestNo: 'poll-man-01', status: 'sending', channel: 'self_manual' });
    mem.settle('poll-ok-01', 'delivered', 3);
    mem.settle('poll-bad-01', 'failed', 0);
    mem.settle('poll-lost-01', 'delivered', 1);

    expect(await pollFaxOnce(pg, vendorsOf(mem.vendor), { role: 'bz_jobs' })).toEqual({
      checked: 6,
      delivered: 2,
      failed: 2,
      pending: 2,
      errors: 0,
      failedTenants: 0,
    });
    expect(await get(ok)).toMatchObject({ status: 'delivered', code: 100 });
    expect(await get(bad)).toMatchObject({ status: 'failed', code: 504 });
    expect(await get(wait)).toMatchObject({ status: 'sending', code: null });
    expect(await get(lost)).toMatchObject({ status: 'delivered', receipt: mem.sent.get('poll-lost-01')!.result.receiptNo });
    expect((await get(ghostOld)).status).toBe('failed');
    expect((await get(ghostNew)).status).toBe('queued');
    expect((await get(manual)).status).toBe('sending'); // bz_jobs 는 self_manual 을 보지 않는다
    const u = await usage();
    expect(u).toEqual([
      { k: `fax:${T}:${mem.sent.get('poll-ok-01')!.result.receiptNo}`, qty: '3.000' },
      { k: `fax:${T}:${mem.sent.get('poll-lost-01')!.result.receiptNo}`, qty: '1.000' },
    ]);
    // 다시 돌려도 끝난 건은 묻지 않고 사용량도 늘지 않는다
    expect((await pollFaxOnce(pg, vendorsOf(mem.vendor), { role: 'bz_jobs' })).checked).toBe(2);
    expect(await usage()).toHaveLength(2);
  });

  it('업체 조회 실패는 그 건만 건너뛴다(기록 그대로, 다음 실행에 다시)', async () => {
    const down: FaxVendor = { verify: async () => {}, send: async () => ({ receiptNo: '1' }), result: async () => Promise.reject(new Error('503')) };
    const id = await row({ requestNo: 'poll-down-01', status: 'sending', receipt: '900000000000000001' });
    const r = await pollFaxOnce(pg, vendorsOf(down), { role: 'bz_jobs' });
    expect(r.errors).toBeGreaterThanOrEqual(1);
    expect(r.failedTenants).toBe(0);
    expect((await get(id)).status).toBe('sending');
  });

it('오래된 대기 건 뒤에 온 완료 건도 조회한다', async () => {
  const mem = memoryFaxVendor();
  await row({ requestNo: 'waiting-0001', status: 'sending', ageMin: 60, receipt: '100000000000000002' });
  const k = 'review-ok-01';
  const receipt = '900000000000000008';
  const id = await row({ requestNo: k, status: 'sending', receipt });
  mem.vendor.result = async (no) =>
    no === k ? { receiptNo: receipt, state: 'delivered', chargedPages: 0, resultCode: 100 } : null;
  for (let i = 0; i < 8 && (await get(id)).status === 'sending'; i++) {
    const r = await pollFaxOnce(pg, vendorsOf(mem.vendor), { role: 'bz_jobs', batch: 1 });
    expect(r.failedTenants).toBe(0);
  }
  expect((await get(id)).status).toBe('delivered');
});

it.each([506, 517])('수신을 확인할 수 없는 결과 %i는 성공 처리하지 않고 과금만 한 번 기록한다', async (code) => {
  const receipt = '900000000000000' + String(code);
  const requestNo = 'check-' + String(code);
  const id = await row({ requestNo, status: 'sending', receipt });
  const mem = memoryFaxVendor();
  mem.vendor.result = async (no) =>
    no === requestNo ? mapResult({ state: 3, result: code, receiptNum: receipt, chargePageCnt: 2 }) : null;
  for (let i = 0; i < 2; i++) await pollFaxOnce(pg, vendorsOf(mem.vendor), { role: 'bz_jobs' });
  expect(await get(id)).toMatchObject({ status: 'failed', code });
  expect((await usage()).filter((r) => r.k === 'fax:' + T + ':' + receipt)).toEqual([
    { k: 'fax:' + T + ':' + receipt, qty: '2.000' },
  ]);
});

  it('응답을 못 받은 뒤 사업자번호를 바꿨어도 보낸 계정으로 묻는다(접수된 팩스를 실패로 보고 다시 보내지 않게)', async () => {
    const mem = memoryFaxVendor();
    const requestNo = 'poll-corp-01';
    const { receiptNo } = await mem.vendor.send({ pdf: new Uint8Array(1), fileName: 'a.pdf', receiver: '0212345678', requestNo });
    const id = await row({ requestNo, status: 'queued', ageMin: 30, corp: '9998887776' });
    // 조직 설정은 새 사업자번호(1234567890). 업체 기록은 보낸 계정(9998887776)에만 있다
    const asked: string[] = [];
    const vendors = new TenantFaxVendors(KEY, (cfg) => ({
      ...mem.vendor,
      result: async (no) => (asked.push(cfg.corpNum), cfg.corpNum === '9998887776' ? mem.vendor.result(no) : null),
    }));
    await pollFaxOnce(pg, vendors, { role: 'bz_jobs' });
    expect(asked).toContain('9998887776');
    expect(await get(id)).toMatchObject({ status: 'sending', receipt: receiptNo });
  });

  it('조직 팩스 설정이 없으면 그 조직은 묻지 않는다(기록 그대로)', async () => {
    const asked: string[] = [];
    const spy: FaxVendor = { verify: async () => {}, send: async () => ({ receiptNo: '1' }), result: async (r) => (asked.push(r), null) };
    const id = await row({ requestNo: 'poll-noset-01', status: 'queued', ageMin: 30 });
    await pg.exec(`delete from app.tenant_fax_setting`);
    const r = await pollFaxOnce(pg, vendorsOf(spy), { role: 'bz_jobs' });
    expect(r).toMatchObject({ checked: 0, failedTenants: 0 });
    expect(asked).toEqual([]);
    expect((await get(id)).status).toBe('queued');
  });
});
