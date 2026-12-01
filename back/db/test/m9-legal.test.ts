import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { asUser, OA, PA, SEED_M2 } from './fixtures-m2';

// 0027: 약관류 문서 본문 해시·버전 불변, 설계사 동의 기록은 본인만·추가만·시행 중 문서만
let t: TestDb;
let cur: string;
let future: string;
let customerDoc: string;
const addDoc = async (type: string, version: string, effective: string, body: string | null) =>
  (
    await t.pg.query<{ id: string }>(
      `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, effective_at)
       values ($1, $2, sha256(convert_to(coalesce($3, 'x'), 'UTF8')), 'k', $3, $4) returning id`,
      [type, version, body, effective],
    )
  ).rows[0]!.id;

beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  cur = await addDoc('planner_terms', 'v0', '2026-01-01', '본문');
  future = await addDoc('planner_terms', 'v1', '2999-01-01', '미래');
  customerDoc = await addDoc('collect_use', '1', '2026-01-01', null);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const accept = (userId: string, forUser: string, doc: string) =>
  asUser(t.db, userId, (tx) =>
    tx.execute(sql`insert into app.user_legal_acceptance (user_id, consent_document_id) values (${forUser}, ${doc})`),
  );

describe('설계사 동의 기록(0027)', () => {
  it('본인 것만 넣고 읽는다(다른 사람 이름으로 넣기 42501, 남의 기록은 안 보임)', SLOW, async () => {
    await accept(PA, PA, cur);
    await expectPgError(accept(PA, OA, cur), '42501');
    const seen = await asUser(t.db, OA, (tx) => tx.execute(sql`select id from app.user_legal_acceptance`));
    expect(seen.rows).toHaveLength(0);
  });

  it('시행 전 문서·고객용 동의서에는 동의할 수 없다(P0001)', SLOW, async () => {
    await expectPgError(accept(OA, OA, future), 'P0001');
    await expectPgError(accept(OA, OA, customerDoc), 'P0001');
  });

  it('은퇴한 문서·더 새 버전에 대체된 문서에는 동의할 수 없다(P0001, 검토 L6·L7)', SLOW, async () => {
    const retired = await addDoc('privacy_policy', 'v0', '2026-01-01', '은퇴');
    await t.pg.query(`update ref.consent_document set retired_at = now() - interval '1 day' where id = $1`, [retired]);
    await expectPgError(accept(OA, OA, retired), 'P0001');
    const old = await addDoc('processing_entrustment', 'v0', '2026-01-01', '구버전');
    const next = await addDoc('processing_entrustment', 'v1', '2026-02-01', '신버전');
    await expectPgError(accept(OA, OA, old), 'P0001');
    await accept(OA, OA, next);
  });

  it('수락 시각을 정하거나, 기록을 고치거나 지울 수 없다(권한 없음)', SLOW, async () => {
    await expectPgError(
      asUser(t.db, OA, (tx) =>
        tx.execute(sql`insert into app.user_legal_acceptance (user_id, consent_document_id, accepted_at) values (${OA}, ${cur}, now())`),
      ),
      '42501',
    );
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`update app.user_legal_acceptance set accepted_at = now()`)), '42501');
    await expectPgError(asUser(t.db, PA, (tx) => tx.execute(sql`delete from app.user_legal_acceptance`)), '42501');
  });

  it('문서 버전 내용은 소유자도 바꿀 수 없고(P0001), 해시가 맞지 않는 본문은 넣을 수 없다(23514)', SLOW, async () => {
    await expectPgError(t.pg.query(`update ref.consent_document set version = 'v9' where id = $1`, [cur]), 'P0001');
    await t.pg.query(`update ref.consent_document set retired_at = '2999-01-01' where id = $1`, [cur]);
    await expectPgError(
      t.pg.query(
        `insert into ref.consent_document (consent_type, version, body_sha256, body_object_key, body_text, effective_at) values ('privacy_policy', 'v0', '\\x00', 'k', '본문', now())`,
      ),
      '23514',
    );
  });
});
