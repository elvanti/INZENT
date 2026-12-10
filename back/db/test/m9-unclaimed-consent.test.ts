import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asRole, expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, CA2, DOC, SEED_M3 } from './fixtures-m3';

// 0051: 미청구 조회 링크에서 고객 동의서 5종을 한 번에 받는다(근거 = 확인 통과한 링크).
let t: TestDb;
const H = (b: string) => Buffer.from(b.repeat(32), 'hex');
const u = (s: string) => `00000000-0000-4000-8000-0000000000${s}`;
const D = { unique_id: u('e2'), sensitive: u('e3'), third_party: u('e4'), claim_delegation: u('e5') };
const app = <T>(fn: Parameters<typeof asRole<T>>[2]) => asRole<T>(t.db, 'bz_app', fn);
const planner = <T>(fn: Parameters<typeof inTenant<T>>[2]) => inTenant<T>(t.db, ctx(TA, PA, 'planner'), fn);

beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3]) await t.pg.exec(s);
  await t.pg.query(`update app.customer set birth_date = '1990-01-01' where id in ($1, $2)`, [CA1, CA2]);
  // 0055: 링크 1개에 쿠폰 1장(쿠폰 규칙 자체는 m9-unclaimed-coupon 이 본다)
  await t.pg.query(`insert into app.coupon_wallet (tenant_id, user_id, balance) values ($1, $2, 100)`, [TA, PA]);
  for (const [type, id] of Object.entries(D))
    await t.pg.query(
      `insert into ref.consent_document (id, consent_type, version, body_sha256, body_object_key, body_text, effective_at)
       values ($1, $2, 'v1', sha256(convert_to($3, 'UTF8')), $4, $3, '2026-01-01')`,
      [id, type, `${type} 본문`, `seed:legal/${type}/v1`],
    );
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const ALL = [DOC, D.unique_id, D.sensitive, D.third_party, D.claim_delegation];
const issueVerified = async (customer: string, tok: Buffer) => {
  const id = await planner(
    async (tx) =>
      (
        await tx.execute<{ id: string }>(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
          values (${TA}, ${customer}, ${tok}::bytea, now() + interval '3 days', ${PA}) returning id`)
      ).rows[0]!.id,
  );
  await app((tx) => tx.execute(sql`select * from app.unclaimed_open(${tok}::bytea)`));
  await app((tx) => tx.execute(sql`select * from app.unclaimed_verify(${tok}::bytea, '1990-01-01'::date)`));
  return id;
};
const docs = (h: Buffer) =>
  app(
    async (tx) =>
      (
        await tx.execute<{ id: string; consent_type: string; version: string; body_text: string; granted: boolean }>(
          sql`select * from app.unclaimed_consent_documents(${h}::bytea)`,
        )
      ).rows,
  );
const consent = (h: Buffer, ids: string[]) =>
  app((tx) => tx.execute(sql`select app.unclaimed_consent(${h}::bytea, ${`{${ids.join(',')}}`}::uuid[])`));
const recordsOf = async (customer: string) =>
  (
    await t.pg.query<{ doc: string; method: string; by: string; link: string | null }>(
      `select consent_document_id::text doc, method, collected_by_user_id::text by, unclaimed_request_id::text link
         from app.consent_record where customer_id = $1 order by created_at, consent_document_id`,
      [customer],
    )
  ).rows;

describe('미청구 링크 동의(0051)', () => {
  it('확인 전에는 동의서도 동의도 못 한다', SLOW, async () => {
    const tok = H('c1');
    await planner((tx) =>
      tx.execute(sql`insert into app.unclaimed_request (tenant_id, customer_id, token_hash, expires_at, created_by)
        values (${TA}, ${CA2}, ${tok}::bytea, now() + interval '3 days', ${PA})`),
    );
    await app((tx) => tx.execute(sql`select * from app.unclaimed_open(${tok}::bytea)`));
    await expectPgError(docs(tok), 'P0001');
    await expectPgError(consent(tok, ALL), 'P0001');
    await planner((tx) => tx.execute(sql`update app.unclaimed_request set status = 'revoked' where customer_id = ${CA2}`));
  });

  it('확인 뒤: 지금 쓰이는 5종(순서 고정, 본문 포함)과 미동의 → 5종 동의 기록(근거 = 링크, 수집자 = 발급자)', SLOW, async () => {
    const tok = H('c2');
    const linkId = await issueVerified(CA2, tok);
    const d = await docs(tok);
    expect(d.map((x) => x.consent_type)).toEqual(['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation']);
    expect(d.every((x) => !x.granted)).toBe(true);
    expect(d[1]!.body_text).toBe('unique_id 본문');
    // 고객이 본 묶음이 지금 5종과 다르면 거부(빠짐·남의 문서)
    await expectPgError(consent(tok, ALL.slice(0, 4)), 'P0001');
    await expectPgError(consent(tok, [...ALL.slice(0, 4), u('ff')]), 'P0001');
    await consent(tok, [...ALL].reverse());
    const rows = await recordsOf(CA2);
    expect(rows.map((r) => r.doc).sort()).toEqual([...ALL].sort());
    expect(rows.every((r) => r.method === 'untact_link' && r.by === PA && r.link === linkId)).toBe(true);
    // 같은 링크로 다시 불러도 늘지 않는다
    await consent(tok, ALL);
    expect((await recordsOf(CA2)).length).toBe(5);
    const audit = await t.pg.query<{ n: number }>(
      `select count(*)::int n from audit.audit_log where action = 'unclaimed_consent' and entity_id = $1`,
      [linkId],
    );
    expect(audit.rows[0]!.n).toBe(1);
    expect((await docs(tok)).every((x) => x.granted)).toBe(true);
  });

  it('동의한 고객에게 새 링크를 보내면 5종 모두 동의 완료로 나온다', SLOW, async () => {
    await planner((tx) =>
      tx.execute(sql`update app.unclaimed_request set status = 'revoked' where customer_id = ${CA2} and status in ('pending','opened')`),
    );
    const tok = H('c3');
    await issueVerified(CA2, tok);
    expect((await docs(tok)).map((x) => x.granted)).toEqual([true, true, true, true, true]);
  });

  it('일부만 동의한 고객(CA1: 수집·이용만)은 나머지가 미동의, 철회한 동의도 미동의', SLOW, async () => {
    const tok = H('c4');
    await issueVerified(CA1, tok);
    expect((await docs(tok)).map((x) => [x.consent_type, x.granted])).toEqual([
      ['collect_use', true],
      ['unique_id', false],
      ['sensitive', false],
      ['third_party', false],
      ['claim_delegation', false],
    ]);
    await t.pg.query(`update app.consent_record set revoked_at = now() where customer_id = $1 and consent_document_id = $2`, [CA1, DOC]);
    expect((await docs(tok))[0]!.granted).toBe(false);
  });

  it('개정: 재동의가 필요한 새 버전이면 미동의, 아니면 이전 동의로 동의 완료', SLOW, async () => {
    await t.pg.query(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at) values
         ('sensitive', 'v2', sha256(convert_to('s2', 'UTF8')), 'seed:legal/sensitive/v2', 's2', true, now() - interval '1 minute'),
         ('third_party', 'v2', sha256(convert_to('t2', 'UTF8')), 'seed:legal/third_party/v2', 't2', false, now() - interval '1 minute')`,
    );
    const d = await docs(H('c3'));
    expect(d.find((x) => x.consent_type === 'sensitive')).toMatchObject({ version: 'v2', granted: false });
    expect(d.find((x) => x.consent_type === 'third_party')).toMatchObject({ version: 'v2', granted: true });
    // 바뀐 묶음으로 다시 동의하면 지금 버전으로 기록된다
    await expectPgError(consent(H('c3'), ALL), 'P0001');
    await consent(H('c3'), d.map((x) => x.id));
    expect((await docs(H('c3'))).every((x) => x.granted)).toBe(true);
  });

  // 0052
  it('같은 링크에서 이미 동의했어도 재동의가 필요한 개정이 시행되면 새로 기록한다', SLOW, async () => {
    await t.pg.query(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at) values
         ('sensitive', 'v3', sha256(convert_to('s3', 'UTF8')), 'seed:legal/sensitive/v3', 's3', true, now() - interval '30 seconds')`,
    );
    const before = (await recordsOf(CA2)).length;
    const d = await docs(H('c3'));
    expect(d.find((x) => x.consent_type === 'sensitive')).toMatchObject({ version: 'v3', granted: false });
    await consent(H('c3'), d.map((x) => x.id));
    expect((await recordsOf(CA2)).length).toBe(before + 5);
    expect((await docs(H('c3'))).every((x) => x.granted)).toBe(true);
  });

  it('재동의 기준은 받은 문서 뒤의 마지막 재동의 개정: 그 뒤 개정이 재동의를 요구하지 않아도 그 앞 동의는 무효', SLOW, async () => {
    await t.pg.query(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at) values
         ('sensitive', 'v4', sha256(convert_to('s4', 'UTF8')), 'seed:legal/sensitive/v4', 's4', false, now() - interval '10 seconds')`,
    );
    // v3 동의가 있으면 v4(재동의 불요)에서도 유효
    expect((await docs(H('c3'))).find((x) => x.consent_type === 'sensitive')).toMatchObject({ version: 'v4', granted: true });
    // v3 동의를 지워 최신이 v2 동의면: v2 뒤에 재동의를 요구한 v3 가 있으므로 무효
    await t.pg.query(
      `delete from app.consent_record where customer_id = $1 and consent_document_id = (select id from ref.consent_document where consent_type = 'sensitive' and version = 'v3')`,
      [CA2],
    );
    expect((await docs(H('c3'))).find((x) => x.consent_type === 'sensitive')).toMatchObject({ version: 'v4', granted: false });
  });

  // 0053
  it('지금 문서보다 늦게 시행됐다가 은퇴한 재동의 개정은 세지 않는다(shared 와 같은 기준)', SLOW, async () => {
    // third_party: 지금 문서는 v2(재동의 불요), 최신 동의는 v1 → 유효. 재동의 v5 가 시행 뒤 은퇴해도 그대로 유효
    await t.pg.query(
      `delete from app.consent_record where customer_id = $1 and consent_document_id in
         (select id from ref.consent_document where consent_type = 'third_party' and version <> 'v1')`,
      [CA2],
    );
    expect((await docs(H('c3'))).find((x) => x.consent_type === 'third_party')).toMatchObject({ version: 'v2', granted: true });
    await t.pg.query(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, requires_reconsent, effective_at, retired_at) values
         ('third_party', 'v5', sha256(convert_to('t5', 'UTF8')), 'seed:legal/third_party/v5', 't5', true, now() - interval '5 seconds', now() - interval '1 second')`,
    );
    expect((await docs(H('c3'))).find((x) => x.consent_type === 'third_party')).toMatchObject({ version: 'v2', granted: true });
  });

  it('링크 근거 칼럼은 앱이 직접 못 쓰고, 다른 고객·확인 전 링크나 서명 아닌 방식으로는 기록되지 않는다', SLOW, async () => {
    const link = (await t.pg.query<{ id: string }>(`select id::text id from app.unclaimed_request where token_hash = $1`, [H('c3')])).rows[0]!.id;
    await expectPgError(
      planner((tx) =>
        tx.execute(sql`insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, collected_by_user_id, granted_at, unclaimed_request_id)
          values (${TA}, ${CA2}, ${DOC}, true, 'untact_link', ${PA}, now(), ${link})`),
      ),
      '42501',
    );
    const ins = (customer: string, method: string, l: string) =>
      t.pg.query(
        `insert into app.consent_record (tenant_id, customer_id, consent_document_id, granted, method, collected_by_user_id, granted_at, unclaimed_request_id)
         values ($1, $2, $3, true, $4, $5, now(), $6)`,
        [TA, customer, DOC, method, PA, l],
      );
    await expectPgError(ins(CA1, 'untact_link', link), 'P0001'); // CA2 의 링크
    await expectPgError(ins(CA2, 'paper_upload', link), '23514');
    const unverified = (await t.pg.query<{ id: string }>(`select id::text id from app.unclaimed_request where token_hash = $1`, [H('c1')])).rows[0]!.id;
    await expectPgError(ins(CA2, 'untact_link', unverified), 'P0001');
  });
});
