// 0019 멱등성 자연 키(부분 UNIQUE 4개)를 인덱스 자체로 검증한다(review/R17-0018_review.md R17-1).
// API 테스트는 잠금 뒤 사전 확인이 먼저 막아서 인덱스까지 가지 않는다. 여기서는 슈퍼유저로 직접 INSERT 해
// ① 중복이 23505(제약 이름)로 막히는지 ② WHERE 밖(삭제·끝난 상태·수락)은 허용되는지 본다.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freshDb, SLOW, type TestDb } from './harness';
import { AA, KA, PA, SEED_M2, TA } from './fixtures-m2';
import { CA1, FA, SEED_M3 } from './fixtures-m3';
import { SEED_M4 } from './fixtures-m4';
import { SEED_M5, TPL_NL } from './fixtures-m5';

let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
}, 120_000);
afterAll(async () => {
  await t?.pg.close();
});

const one = async <T>(q: string, p: unknown[] = []) => (await t.pg.query<T>(q, p)).rows[0]!;
/** 23505 이고 그 제약 이름인지(PGlite·node-postgres 모두 오류 객체에 constraint 가 있다) */
async function expectUnique(p: Promise<unknown>, constraint: string) {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e as { code?: string; constraint?: string; cause?: { code?: string; constraint?: string } },
  );
  expect(err, `expected 23505 ${constraint}, but succeeded`).toBeDefined();
  expect([err!.code ?? err!.cause?.code, err!.constraint ?? err!.cause?.constraint]).toEqual(['23505', constraint]);
}
const setStatus = (id: string, s: string) =>
  t.pg.exec(`alter table app.claim disable trigger user; update app.claim set status = '${s}' where id = '${id}';
             alter table app.claim enable trigger user`);
const newClaim = async () =>
  (
    await one<{ id: string }>(
      `insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_customer_id, insured_name)
       values ($1, $2, $2, 'non_life', $3, 'in_person', $4, '김고객') returning id`,
      [TA, PA, TPL_NL, CA1],
    )
  ).id;
const reclaimOf = async (orig: string) =>
  (
    await one<{ id: string }>(
      `insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, source, reclaim_of_id, insured_name)
       select tenant_id, owner_user_id, owner_user_id, line, template_id, sign_mode, 'reclaim', id, insured_name from app.claim where id = $1
       returning id`,
      [orig],
    )
  ).id;

describe('0019 멱등성 부분 UNIQUE', () => {
  it('attach_file_once: 같은 청구·같은 파일의 살아 있는 첨부는 1개, 삭제 후 다시 붙이기는 허용', SLOW, async () => {
    const claim = await newClaim();
    const add = (order: number) =>
      t.pg.query(
        `insert into app.claim_attachment (tenant_id, claim_id, file_id, page_order, uploaded_by) values ($1, $2, $3, $4, 'planner')`,
        [TA, claim, FA, order],
      );
    await add(1);
    await expectUnique(add(2), 'attach_file_once');
    await t.pg.query(`update app.claim_attachment set deleted_at = now() where claim_id = $1`, [claim]);
    await add(2);
  });

  it('claim_one_open_reclaim: 열린 상태의 재청구는 원본당 1개, 끝난 상태·삭제는 WHERE 밖', SLOW, async () => {
    const orig = await newClaim();
    await setStatus(orig, 'sent');
    const OPEN = ['draft', 'awaiting_signature', 'signed', 'document_ready', 'sending', 'failed', 'partially_failed'];
    const CLOSED = ['sent', 'canceled'];
    const r1 = await reclaimOf(orig);
    for (const s of OPEN) {
      await setStatus(r1, s);
      await expectUnique(reclaimOf(orig), 'claim_one_open_reclaim');
    }
    for (const s of CLOSED) {
      await setStatus(r1, s);
      const r = await reclaimOf(orig); // 끝난 재청구가 있으면 새로 열 수 있다
      await t.pg.query(`update app.claim set deleted_at = now() where id = $1`, [r]); // 삭제된 draft 는 WHERE 밖
    }
    // 인덱스 WHERE 의 상태 집합이 위 OPEN 과 같다(API OPEN_RECLAIM_STATUSES 대조는 back/api reclaim 테스트)
    const def = (await one<{ d: string }>(`select indexdef d from pg_indexes where indexname = 'claim_one_open_reclaim'`)).d;
    expect([...def.matchAll(/'([a-z_]+)'::app\.claim_status/g)].map((m) => m[1]).sort()).toEqual([...OPEN].sort());
  });

  it('R17-8: partially_failed 재청구가 있으면 새 재청구는 막히고, 그 재청구를 다시 보내는(sending) 전이는 막히지 않는다', SLOW, async () => {
    const orig = await newClaim();
    await setStatus(orig, 'sent');
    const r1 = await reclaimOf(orig);
    await setStatus(r1, 'partially_failed');
    await expectUnique(reclaimOf(orig), 'claim_one_open_reclaim');
    await setStatus(r1, 'sending'); // 같은 행의 상태만 바뀌므로 인덱스 충돌 없음
  });

  it('invitation_one_pending: 같은 조직·이메일의 수락 전 초대는 1개, 수락된 초대는 WHERE 밖', SLOW, async () => {
    const inv = (hash: string) =>
      t.pg.query(
        `insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
         values ($1, 'dup@x.com', 'planner', decode($2, 'hex'), now() + interval '1 day', $3)`,
        [TA, hash, AA],
      );
    await inv('e1');
    await expectUnique(inv('e2'), 'invitation_one_pending');
    // 대소문자만 다른 이메일도 같다(citext)
    await expectUnique(
      t.pg.query(
        `insert into app.invitation (tenant_id, email, role, token_hash, expires_at, created_by)
         values ($1, 'DUP@x.com', 'planner', decode('e3', 'hex'), now() + interval '1 day', $2)`,
        [TA, AA],
      ),
      'invitation_one_pending',
    );
    await t.pg.query(`update app.invitation set accepted_at = now() where tenant_id = $1 and email = 'dup@x.com'`, [TA]);
    await inv('e4');
  });

  it('file_once: 같은 DEK·같은 암호문 해시의 살아 있는 파일은 1개, 삭제된 파일은 WHERE 밖, 다른 해시는 허용', SLOW, async () => {
    const sha = (b: string) => Buffer.alloc(32, b);
    const file = (h: Buffer) =>
      t.pg.query(
        `insert into app.file_object (tenant_id, owner_user_id, purpose, storage_key, mime, size_bytes, cipher_bytes, data_key_id, sha256_cipher)
         values ($1, $2, 'claim_attachment', $3, 'image/jpeg', 1, 50, $4, $5)`,
        [TA, PA, `k/${crypto.randomUUID()}`, KA, h],
      );
    await file(sha('c'));
    await expectUnique(file(sha('c')), 'file_once');
    await file(sha('d'));
    await t.pg.query(`update app.file_object set deleted_at = now() where data_key_id = $1 and sha256_cipher = $2`, [
      KA,
      sha('c'),
    ]);
    await file(sha('c'));
  });

});
