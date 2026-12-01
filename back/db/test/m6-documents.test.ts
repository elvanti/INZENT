import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimDocument } from './support/schema/app';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, KA, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { FA, SEED_M3 } from './fixtures-m3';
import { INS_LIFE, INS_NL, SEED_M4 } from './fixtures-m4';
import { CLA, SEED_M5, TPL_NL } from './fixtures-m5';
import { SEED_M6 } from './fixtures-m6';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5, SEED_M6]) await t.pg.exec(s);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
const owner = ctx(TA, OA, 'owner');
type C = typeof planner;
type Role = 'bz_app' | 'bz_crypto';
const h32 = (b: number) => new Uint8Array(32).fill(b);
// 0019 file_once: 같은 DEK·같은 암호문 해시의 살아 있는 파일은 1개라, 파일 행마다 다른 해시를 쓴다
const uniqueSha = () => crypto.getRandomValues(new Uint8Array(32));

/** draft 청구 + 대상 2개(손해·생명) */
const newClaim = (signMode: 'in_person' | 'untact' = 'in_person') =>
  inTenant(t.db, planner, async (tx) => {
    const id = (
      await tx.execute<{ id: string }>(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name)
        values (${TA}, ${PA}, ${PA}, 'non_life', ${TPL_NL}, ${signMode}, '김고객') returning id`)
    ).rows[0]!.id;
    await tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values (${TA}, ${id}, 1, ${INS_NL}), (${TA}, ${id}, 2, ${INS_LIFE})`);
    return id;
  });
const setStatus = (id: string, status: string, role: Role = 'bz_app') =>
  inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim set status = ${status}::app.claim_status where id = ${id}`), role);
const targets = async (id: string) =>
  (await t.pg.query<{ id: string }>(`select id from app.claim_target where claim_id = $1 order by seq`, [id])).rows.map((r) => r.id);
const docFile = (c: C = planner, purpose = 'claim_document', role: Role = 'bz_crypto') =>
  inTenant(
    t.db,
    c,
    async (tx) =>
      (
        await tx.execute<{ id: string }>(sql`insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
          values (${TA}, ${c.userId}, ${purpose}::app.file_purpose, ${'doc/' + crypto.randomUUID()}, 'application/pdf', 1, 50, ${KA}, ${uniqueSha()}::bytea) returning id`)
      ).rows[0]!.id,
    role,
  );
const addDoc = (target: string, file: string, o: { c?: C; role?: Role; kind?: string; verified?: boolean | null } = {}) =>
  inTenant(
    t.db,
    o.c ?? planner,
    async (tx) =>
      (
        await tx.execute<{ id: string }>(sql`insert into app.claim_document (tenant_id, claim_target_id, kind, file_id, page_count, pdf_sha256, commitment_verified, generated_by_user_id)
          values (${TA}, ${target}, ${o.kind ?? 'fax_bundle'}, ${file}, 2, ${h32(5)}::bytea, ${o.verified ?? null}, ${(o.c ?? planner).userId}) returning id`)
      ).rows[0]!.id,
    o.role ?? 'bz_crypto',
  );
const live = async (id: string) =>
  (
    await t.pg.query<{ n: number }>(
      `select count(*)::int n from app.claim_document d join app.claim_target t on t.id = d.claim_target_id
        where t.claim_id = $1 and d.superseded_by is null and d.invalidated_at is null`,
      [id],
    )
  ).rows[0]!.n;

describe('문서 등록', () => {
  it('민감 경로(bz_crypto)·소유 planner만 등록한다(bz_app·owner·assistant 불가)', SLOW, async () => {
    const id = await newClaim();
    await setStatus(id, 'signed');
    const [tg] = await targets(id);
    const f = await docFile();
    await expectPgError(addDoc(tg!, f, { role: 'bz_app' }), '42501');
    await expectPgError(addDoc(tg!, f, { c: owner }), '42501');
    await expectPgError(addDoc(tg!, f, { c: assistant }), '42501');
    await addDoc(tg!, f);
  });

  it('서명 전(draft) 청구에는 등록 불가, 파일은 claim_document 용도·청구 소유자 것', SLOW, async () => {
    const id = await newClaim();
    const [tg] = await targets(id);
    await expectPgError(addDoc(tg!, await docFile()), 'P0001');
    await setStatus(id, 'signed');
    await expectPgError(addDoc(tg!, FA), 'P0001'); // consent_evidence 용도 파일
    await expectPgError(docFile(planner, 'claim_attachment'), '42501'); // 민감 경로는 문서 파일만 등록
  });

  it('비대면 청구 문서는 commitment 확인이 있어야 한다', SLOW, async () => {
    const id = await newClaim('untact');
    await setStatus(id, 'signed');
    const [tg] = await targets(id);
    await expectPgError(addDoc(tg!, await docFile()), 'P0001');
    await addDoc(tg!, await docFile(), { verified: true });
  });

  it('다시 등록하면 이전 문서는 대체 표시, (대상, 종류)마다 살아 있는 것은 1개', SLOW, async () => {
    const id = await newClaim();
    await setStatus(id, 'signed');
    const [tg] = await targets(id);
    const first = await addDoc(tg!, await docFile());
    const second = await addDoc(tg!, await docFile());
    const r = await t.pg.query<{ s: string | null }>(`select superseded_by::text s from app.claim_document where id = $1`, [first]);
    expect(r.rows[0]!.s).toBe(second);
    expect(await live(id)).toBe(1);
  });
});

describe('청구 상태와 문서', () => {
  it('document_ready는 모든 대상에 살아 있는 묶음 문서가 있어야 한다', SLOW, async () => {
    const id = await newClaim();
    await setStatus(id, 'signed');
    const [t1, t2] = await targets(id);
    await addDoc(t1!, await docFile());
    await expectPgError(setStatus(id, 'document_ready', 'bz_crypto'), 'P0001');
    await addDoc(t2!, await docFile(), { kind: 'claim_form' }); // 묶음 문서가 아니면 부족
    await expectPgError(setStatus(id, 'document_ready', 'bz_crypto'), 'P0001');
    await addDoc(t2!, await docFile());
    await setStatus(id, 'document_ready', 'bz_crypto');
  });

  it('draft로 되돌리면 문서는 무효화되고(행은 남음), 다시 서명·등록해야 document_ready', SLOW, async () => {
    const id = await newClaim();
    await setStatus(id, 'signed');
    for (const tg of await targets(id)) await addDoc(tg, await docFile());
    await setStatus(id, 'document_ready', 'bz_crypto');
    await setStatus(id, 'draft');
    expect(await live(id)).toBe(0);
    await setStatus(id, 'signed');
    await expectPgError(setStatus(id, 'document_ready', 'bz_crypto'), 'P0001');
  });

  it('문서 행은 불변(앱 권한 없음, 슈퍼유저도 트리거가 막음)', SLOW, async () => {
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim_document set page_count = 9`), 'bz_crypto'), '42501');
    await expectPgError(t.pg.query(`update app.claim_document set page_count = 9`), 'P0001');
    await expectPgError(t.pg.query(`delete from app.claim_document`), 'P0001');
  });

  it('bz_app은 보이는 청구의 문서 메타를 읽고, Drizzle 정의로 조회된다', SLOW, async () => {
    const rows = await inTenant(t.db, planner, (tx) => tx.select().from(claimDocument));
    expect(rows.length).toBeGreaterThan(0);
    const mine = await inTenant(t.db, planner, (tx) =>
      tx.execute<{ n: number }>(sql`select count(*)::int n from app.claim_document d join app.claim_target t on t.id = d.claim_target_id where t.claim_id = ${CLA}`),
    );
    expect(mine.rows[0]!.n).toBe(1);
  });
});
