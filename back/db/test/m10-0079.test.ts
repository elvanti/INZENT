import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, OA, OB, PA, SA, SEED_M2, TA, TB } from './fixtures-m2';
import { INS_LIFE, INS_NL, SEED_M4 } from './fixtures-m4';
import { SEED_M3 } from './fixtures-m3';
import { invariantViolations } from './invariants';

// 0079: 설계사 프로필(본인만)·공개 명함(app.planner_card, slug 로 그 사람 칸만)·보험사별 사번(본인만)
let t: TestDb;
const SLUG = 'AbCdEfGhIjKlMnOpQrStUv';
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
  await t.pg.exec(SEED_M3);
  await t.pg.exec(SEED_M4);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const owner = ctx(TA, OA, 'owner');
type C = typeof planner;
const save = (c: C, user: string, slug: string | null = null) =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`insert into app.planner_profile (tenant_id, user_id, title, phone, fax, office_address, intro, specialties, careers, photo, photo_mime, card_slug)
                   values (${c.tenantId}, ${user}, '보험 전문가', '01012345678', '0212345678', '서울 예시구 1', '잘 챙깁니다',
                           array['실손','암보험'], '[{"year":2024,"text":"예시 수상"}]'::jsonb, '\\x0102'::bytea, 'image/png', ${slug})
                   on conflict (tenant_id, user_id) do update set card_slug = excluded.card_slug returning user_id`),
  );
const card = (slug: string) =>
  inTenant(t.db, ctx(TB, OB, 'owner'), async (tx) => (await tx.execute(sql`select * from app.planner_card(${slug})`)).rows);

describe('0079 설계사 프로필·명함·사번', () => {
  it('프로필은 본인만 쓰고 읽는다(대표도 남의 프로필은 못 본다)', SLOW, async () => {
    expect((await save(planner, PA)).rows).toHaveLength(1);
    await expectPgError(save(owner, PA), '42501');
    const seen = (c: C) =>
      inTenant(t.db, c, async (tx) => (await tx.execute(sql`select user_id from app.planner_profile`)).rows.length);
    expect(await seen(planner)).toBe(1);
    expect(await seen(owner)).toBe(0);
    expect(await seen(ctx(TA, SA, 'assistant'))).toBe(0);
  });

  it('칸 규칙: 전화·팩스 숫자, 소개 60자, 사진과 형식은 같이, slug 22자', SLOW, async () => {
    const bad = (set: string) =>
      inTenant(t.db, planner, (tx) => tx.execute(sql.raw(`update app.planner_profile set ${set} where user_id = '${PA}'`)));
    await expectPgError(bad(`phone = '010-1234'`), '23514');
    await expectPgError(bad(`intro = repeat('가', 61)`), '23514');
    await expectPgError(bad(`photo_mime = null`), '23514');
    await expectPgError(bad(`photo_mime = 'image/gif'`), '23514');
    await expectPgError(bad(`card_slug = 'short'`), '23514');
  });

  it('명함은 slug 가 있을 때만, 다른 조직 문맥에서도 그 사람 칸만 돌려준다', SLOW, async () => {
    expect(await card(SLUG)).toEqual([]);
    await save(planner, PA, SLUG);
    const [c] = (await card(SLUG)) as Record<string, unknown>[];
    expect(c).toMatchObject({ name: 'PA', email: 'pa@x.com', org_name: 'A 지점', team_name: null, title: '보험 전문가', fax: '0212345678', specialties: ['실손', '암보험'], careers: [{ year: 2024, text: '예시 수상' }], photo_mime: 'image/png' });
    expect(await card('x')).toEqual([]);
    expect(await card('AbCdEfGhIjKlMnOpQrStUw')).toEqual([]);
    // 끄면(slug 없음) 안 보이고, 퇴사하면 안 보인다
    await save(planner, PA, null);
    expect(await card(SLUG)).toEqual([]);
    await save(planner, PA, SLUG);
    await t.pg.query(`update app.membership set status = 'left' where tenant_id = $1 and user_id = $2`, [TA, PA]);
    expect(await card(SLUG)).toEqual([]);
    await t.pg.query(`update app.membership set status = 'active' where tenant_id = $1 and user_id = $2`, [TA, PA]);
    // 부른 쪽 문맥은 그대로다
    const after = await inTenant(t.db, ctx(TB, OB, 'owner'), async (tx) => {
      await tx.execute(sql`select * from app.planner_card(${SLUG})`);
      return (await tx.execute<{ t: string }>(sql`select current_setting('app.tenant_id', true) as t`)).rows[0]!.t;
    });
    expect(after).toBe(TB);
  });

  it('보험사별 사번은 본인만, 보험사마다 하나', SLOW, async () => {
    const add = (c: C, user: string, ins: number, code: string) =>
      inTenant(t.db, c, (tx) =>
        tx.execute(sql`insert into app.planner_insurer_code (tenant_id, user_id, insurer_id, code) values (${c.tenantId}, ${user}, ${ins}, ${code})`),
      );
    await add(planner, PA, INS_NL, '20528925');
    await add(planner, PA, INS_LIFE, 'A-1');
    await expectPgError(add(planner, PA, INS_NL, '2'), '23505');
    await expectPgError(add(owner, PA, INS_NL, '3'), '42501');
    await expectPgError(add(planner, PA, INS_LIFE + 100, '4'), '23503');
    const list = (c: C) =>
      inTenant(t.db, c, async (tx) => (await tx.execute(sql`select code from app.planner_insurer_code order by code`)).rows);
    expect(await list(planner)).toEqual([{ code: '20528925' }, { code: 'A-1' }]);
    expect(await list(owner)).toEqual([]);
  });

  it('보안 불변식 위반 없음(RLS FORCE·소유자·DEFINER search_path·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
