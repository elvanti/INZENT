import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, REAL_PG, SLOW, type TestDb } from './harness';
import { ctx, inTenant, KA, KB, OA, PA, SA, SEED_M2, TA } from './fixtures-m2';
import { encHex, FA, SEED_M3 } from './fixtures-m3';
import { INS_NL, SEED_M4 } from './fixtures-m4';
import { SEED_M5, TPL_NL } from './fixtures-m5';

// D-053 T2-1(FN-058): claim.values_enc 쓰기 경로(0007 assert_dek_owner, 0017 유예 거부)와 0023 서명 commitment(민감 값이 바뀌면 재서명).
let t: TestDb;
const KO = '00000000-0000-4000-8000-0000000002f9'; // 같은 테넌트(TA) owner OA의 DEK(남의 DEK)
beforeAll(async () => {
  t = await freshDb();
  for (const s of [SEED_M2, SEED_M3, SEED_M4, SEED_M5]) await t.pg.exec(s);
  await t.pg.exec(`insert into app.key_generation (user_id, generation) values ('${OA}', 1);
                   insert into app.data_key (id, tenant_id, owner_user_id, generation, created_by) values ('${KO}', '${TA}', '${OA}', 1, 'planner_device');`);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const assistant = ctx(TA, SA, 'assistant');
type C = typeof planner;
/** 봉투 모양 가짜 암호문. tail을 바꾸면 같은 DEK의 다른 암호문 */
const blob = (dek: string, tail = 0) => {
  const b = Uint8Array.from(encHex(dek).match(/../g)!.map((x) => parseInt(x, 16)));
  b[b.length - 1] = tail;
  return b;
};
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

const newClaim = (c: C, enc: Uint8Array | null = null) =>
  inTenant(t.db, c, async (tx) => {
    const r = await tx.execute<{ id: string }>(sql`
      insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, insured_name, values_enc)
      values (${TA}, ${PA}, ${c.userId}, 'non_life', ${TPL_NL}, 'in_person', '김고객', ${enc}::bytea) returning id`);
    return r.rows[0]!.id;
  });
const setEnc = (c: C, id: string, enc: Uint8Array | null) =>
  inTenant(t.db, c, (tx) => tx.execute(sql`update app.claim set values_enc = ${enc}::bytea where id = ${id}`));
const setValues = (id: string, v: object) =>
  inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim set values = ${JSON.stringify(v)}::jsonb where id = ${id}`));
const sign = (id: string, role = 'insured') =>
  inTenant(t.db, planner, (tx) =>
    tx.execute(sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
                   values (${TA}, ${id}, ${role}::app.party_role, '김고객', 'in_person', ${FA}, ${new Uint8Array(32).fill(1)}::bytea, now())`),
  );
const sigs = async (id: string) =>
  (
    await t.pg.query<{ role: string; c: string | null; inv: boolean }>(
      `select party_role::text role, encode(commitment_sha256, 'hex') c, invalidated_at is not null inv from app.signature where claim_id = $1 order by created_at, party_role`,
      [id],
    )
  ).rows.map((r) => ({ ...r }));

describe('values_enc 쓰기: assert_dek_owner(0007·0017)', () => {
  it('청구 소유 planner의 active DEK만: 다른 테넌트 DEK·같은 테넌트 남의 DEK는 생성·수정 모두 거부', SLOW, async () => {
    const id = await newClaim(planner, blob(KA));
    await setEnc(planner, id, blob(KA, 2));
    await expectPgError(newClaim(planner, blob(KB)), 'P0001');
    await expectPgError(newClaim(planner, blob(KO)), 'P0001');
    await expectPgError(setEnc(planner, id, blob(KB)), 'P0001');
    await expectPgError(setEnc(planner, id, blob(KO)), 'P0001');
    // assistant 대리 작성도 DEK는 청구 소유 planner 것
    await newClaim(assistant, blob(KA, 3));
    await expectPgError(newClaim(assistant, blob(KO)), 'P0001');
  });

  it('bz_app은 values_enc를 읽지 못한다(§4-1 열 GRANT), 소유 planner의 bz_crypto는 읽는다', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 4));
    await expectPgError(inTenant(t.db, planner, (tx) => tx.execute(sql`select values_enc from app.claim where id = ${id}`)), '42501');
    const r = await inTenant(t.db, planner, (tx) => tx.execute<{ v: Uint8Array }>(sql`select values_enc v from app.claim where id = ${id}`), 'bz_crypto');
    expect(sha(r.rows[0]!.v)).toBe(sha(blob(KA, 4)));
  });
});

describe('서명 commitment(0023)', () => {
  // 비민감 값이 실제로 바뀌면 0024가 서명을 무효화한다(D-054, m9-claim-content.test.ts). 여기서는 같은 값 갱신만 본다
  it('대면 서명은 그때의 values_enc sha256에 묶이고, 민감 값이 바뀌면 무효(재서명), 같은 비민감 값·같은 암호문 갱신은 유지', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 10));
    await sign(id);
    expect(await sigs(id)).toEqual([{ role: 'insured', c: sha(blob(KA, 10)), inv: false }]);
    await setValues(id, {}); // 기본값 '{}'과 같은 값
    await setEnc(planner, id, blob(KA, 10)); // 같은 값이면 트리거 조건(IS DISTINCT FROM) 밖
    expect((await sigs(id))[0]!.inv).toBe(false);
    await setEnc(planner, id, blob(KA, 11));
    expect((await sigs(id))[0]!.inv).toBe(true);
    // 재서명: 새 서명은 새 암호문에 묶인다(살아 있는 서명은 역할당 1개 — 무효 표시된 것은 자리를 비운다)
    await sign(id);
    expect((await sigs(id))[1]).toEqual({ role: 'insured', c: sha(blob(KA, 11)), inv: false });
  });

  it('민감 값이 없을 때 받은 서명(commitment NULL)은 민감 값을 새로 넣거나 지우면 무효', SLOW, async () => {
    const id = await newClaim(planner);
    await sign(id);
    expect((await sigs(id))[0]).toEqual({ role: 'insured', c: null, inv: false });
    await setEnc(planner, id, blob(KA, 20));
    expect((await sigs(id))[0]!.inv).toBe(true);
    await sign(id);
    await setEnc(planner, id, null);
    expect((await sigs(id)).every((s) => s.inv)).toBe(true);
  });

  it('앱은 commitment를 직접 넣지 못한다(열 GRANT 밖 → 42501), 서명 후 values_enc 변경은 draft에서만(0007 내용 잠금)', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 30));
    await expectPgError(
      inTenant(t.db, planner, (tx) =>
        tx.execute(sql`insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, commitment_sha256, signed_at)
                       values (${TA}, ${id}, 'insured', '김고객', 'in_person', ${FA}, ${new Uint8Array(32).fill(1)}::bytea, ${new Uint8Array(32).fill(9)}::bytea, now())`),
      ),
      '42501',
    );
    await inTenant(t.db, planner, (tx) =>
      tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id) values (${TA}, ${id}, 1, ${INS_NL})`),
    );
    await sign(id);
    await inTenant(t.db, planner, (tx) => tx.execute(sql`update app.claim set status = 'signed' where id = ${id}`));
    await expectPgError(setEnc(planner, id, blob(KA, 31)), 'P0001');
    expect((await sigs(id))[0]!.inv).toBe(false);
  });
});

const audits = async (id: string) =>
  (
    await t.pg.query<{ actor_type: string; actor_id: string | null; field: string; meta: Record<string, unknown> }>(
      `select actor_type, actor_id, field, meta from audit.audit_log where action = 'claim_sensitive_change' and entity_id = $1 order by id`,
      [id],
    )
  ).rows.map((r) => ({ ...r }));

describe('감사·메타(0023, 검토 M2·L1·L3)', () => {
  it('민감 값 변경으로 서명이 무효가 되면 감사 1행(사유·무효 건수·행위자, 암호문·평문 없음), 무효가 없으면 소유자 변경은 기록 안 함', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 50));
    await setEnc(planner, id, blob(KA, 51)); // 서명 없음·소유자 → 기록 없음
    expect(await audits(id)).toEqual([]);
    await sign(id);
    await sign(id, 'contractor');
    await setEnc(planner, id, blob(KA, 52));
    expect(await audits(id)).toEqual([
      { actor_type: 'user', actor_id: PA, field: 'values_enc', meta: { reason: 'values_enc_changed', op: 'replace', invalidated: 2, revoked: 0, delegate: false } },
    ]);
  });

  it('대리 작성 assistant가 민감 값을 바꾸거나 지우면 서명이 없어도 감사(delegate: true)', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 60));
    await setEnc(assistant, id, blob(KA, 61));
    await setEnc(assistant, id, null);
    expect((await audits(id)).map((a) => [a.actor_id, a.meta])).toEqual([
      [SA, { reason: 'values_enc_changed', op: 'replace', invalidated: 0, revoked: 0, delegate: true }],
      [SA, { reason: 'values_enc_changed', op: 'clear', invalidated: 0, revoked: 0, delegate: true }],
    ]);
  });

  it('대리 작성 assistant가 민감 값을 담아 청구를 만들어도 감사(0041, op set·delegate true), 본인 작성은 기록 없음', SLOW, async () => {
    const mine = await newClaim(planner, blob(KA, 80));
    expect(await audits(mine)).toEqual([]);
    const id = await newClaim(assistant, blob(KA, 81));
    expect((await audits(id)).map((a) => [a.actor_id, a.meta])).toEqual([
      [SA, { reason: 'values_enc_changed', op: 'set', invalidated: 0, revoked: 0, delegate: true }],
    ]);
  });

  it('has_sensitive_values: bz_app이 읽는 불리언(암호문 아님), values_enc를 따라간다', SLOW, async () => {
    const id = await newClaim(planner);
    const has = async () =>
      (await inTenant(t.db, planner, (tx) => tx.execute<{ h: boolean }>(sql`select has_sensitive_values h from app.claim where id = ${id}`))).rows[0]!.h;
    expect(await has()).toBe(false);
    await setEnc(planner, id, blob(KA, 70));
    expect(await has()).toBe(true);
    await setEnc(planner, id, null);
    expect(await has()).toBe(false);
  });
});

describe('서명 삽입과 민감 값 변경의 동시 실행(검토 M1)', () => {
  it('서명 삽입은 guard 단계에서 청구 행을 잠근다(FK 검사의 KEY SHARE보다 먼저 — 탐침 BEFORE 트리거가 그 시점 xmax를 본다)', SLOW, async () => {
    // FK(RI) 검사는 AFTER 트리거라 BEFORE 단계에는 아직 잠금이 없다. guard(이름순 먼저) 뒤에 도는 탐침이 청구 행 xmax = 이 트랜잭션인지 기록한다
    await t.pg.exec(`create table public.t21_probe (locked boolean);
      create function public.t21_probe() returns trigger language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
      begin
        insert into public.t21_probe select c.xmax::text = (pg_current_xact_id()::text::bigint % 4294967296)::text from app.claim c where c.id = new.claim_id;
        return new;
      end $$;
      create trigger zz_t21_probe before insert on app.signature for each row execute function public.t21_probe();`);
    try {
      const id = await newClaim(planner, blob(KA, 80));
      await sign(id);
      expect((await t.pg.query<{ locked: boolean }>(`select locked from public.t21_probe`)).rows).toEqual([{ locked: true }]);
    } finally {
      await t.pg.exec(`drop trigger zz_t21_probe on app.signature; drop function public.t21_probe(); drop table public.t21_probe;`);
    }
  });

  // 실 PG에서만(PGlite는 연결 하나라 겹치지 않는다): 민감 값 UPDATE가 커밋 전이면 서명 삽입이 기다렸다가 새 암호문에 묶인다
  it.skipIf(!REAL_PG)('실 PG: 진행 중인 values_enc 변경이 커밋될 때까지 서명 삽입이 기다리고, 새 암호문 commitment로 살아 있다', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 90));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let updated!: () => void;
    const didUpdate = new Promise<void>((r) => (updated = r));
    const t1 = t.pg.transaction(async (tx) => {
      await tx.query(`update app.claim set values_enc = $1::bytea where id = $2`, [blob(KA, 91), id]);
      updated();
      await gate;
    });
    await didUpdate;
    let inserted = false;
    const t2 = t.pg
      .query(
        `insert into app.signature (tenant_id, claim_id, party_role, signer_name, method, image_file_id, preview_sha256, signed_at)
         values ($1, $2, 'insured', '김고객', 'in_person', $3, $4, now())`,
        [TA, id, FA, new Uint8Array(32).fill(1)],
      )
      .then(() => (inserted = true));
    await new Promise((r) => setTimeout(r, 500));
    expect(inserted).toBe(false); // FOR SHARE가 진행 중인 UPDATE를 기다린다
    release();
    await t1;
    await t2;
    expect(await sigs(id)).toEqual([{ role: 'insured', c: sha(blob(KA, 91)), inv: false }]);
  });
});

describe('유예(loss_pending, 0017)', () => {
  it('소유자 세대가 분실 선언 유예 중이면 기존 DEK로도 values_enc를 쓰지 못한다', SLOW, async () => {
    const id = await newClaim(planner, blob(KA, 40));
    await t.pg.query(
      `update app.key_generation set status = 'loss_pending', loss_declared_at = now(), loss_cooldown_until = now() + interval '24 hours'
        where user_id = $1 and status = 'active'`,
      [PA],
    );
    let msg = '';
    await setEnc(planner, id, blob(KA, 41)).catch((e: { cause?: { message?: string } }) => (msg = e.cause?.message ?? ''));
    expect(msg).toContain('under loss declaration');
    await expectPgError(newClaim(planner, blob(KA, 42)), 'P0001');
  });
});
