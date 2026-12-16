import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expectPgError, freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, OA, OB, PA, SEED_M2, TA, TB } from './fixtures-m2';
import { invariantViolations } from './invariants';

// 0080: 알림 받을 브라우저(본인만)·상담 미리 알림·발송 함수(app.push_reminder_claim, 조직을 넘어 때가 된 것만 한 번)
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const owner = ctx(TA, OA, 'owner');
const ownerB = ctx(TB, OB, 'owner');
type C = typeof planner;
const KEY = 'B' + 'x'.repeat(86); // p256dh 자리(65바이트 base64url = 87자)
const AUTH = 'a'.repeat(22);
const ep = (n: string) => `https://fcm.googleapis.com/fcm/send/${n}`;
// 2027-01-10 05:00Z = 한국 14:00
const NOW = '2027-01-10T05:00:00Z';

const subscribe = (c: C, user: string, endpoint: string) =>
  inTenant(t.db, c, (tx) =>
    tx.execute(sql`insert into app.push_subscription (tenant_id, user_id, endpoint, p256dh, auth)
                   values (${c.tenantId}, ${user}, ${endpoint}, ${KEY}, ${AUTH})`),
  );
const consult = async (c: C, at: string, remind: number | null) =>
  (
    await inTenant(t.db, c, (tx) =>
      tx.execute<{ id: string }>(sql`insert into app.consultation (tenant_id, planner_user_id, customer_name, stage, at, remind_minutes, created_by_user_id)
                     values (${c.tenantId}, ${c.userId}, '김예시', 'first_meeting', ${at}::timestamp, ${remind}, ${c.userId}) returning id`),
    )
  ).rows[0]!.id;
/** API 발송 작업처럼 컨텍스트 없이 bz_app 으로 부른다 */
const claim = (now = NOW) =>
  t.db.transaction(async (tx) => {
    await tx.execute(sql`set local role bz_app`);
    return (await tx.execute<Record<string, unknown>>(sql`select * from app.push_reminder_claim(${now}::timestamptz, 100)`))
      .rows;
  });

describe('0080 웹 푸시 상담 알림', () => {
  it('구독은 본인만 넣고 본다(대표도 남의 구독은 못 본다)', SLOW, async () => {
    await subscribe(planner, PA, ep('pa-1'));
    await expectPgError(subscribe(owner, PA, ep('pa-2')), '42501');
    await expectPgError(subscribe(planner, PA, ep('pa-1')), '23505');
    await expectPgError(subscribe(planner, PA, 'http://fcm.googleapis.com/x'), '23514');
    const seen = (c: C) =>
      inTenant(t.db, c, async (tx) => (await tx.execute(sql`select endpoint from app.push_subscription`)).rows.length);
    expect(await seen(planner)).toBe(1);
    expect(await seen(owner)).toBe(0);
  });

  it('미리 알림은 10·30·60·1440분만', SLOW, async () => {
    await expectPgError(consult(planner, '2027-01-10T15:00', 15), '23514');
  });

  it('때가 된 상담만, 조직을 넘어, 한 번만 잡고 고객 이름은 돌려주지 않는다', SLOW, async () => {
    await subscribe(ownerB, OB, ep('ob-1'));
    const due = await consult(planner, '2027-01-10T14:20', 30); // 13:50 에 알릴 것 → 지금(14:00) 보냄
    const notYet = await consult(planner, '2027-01-10T14:50', 30); // 14:20 에 알릴 것
    const past = await consult(planner, '2027-01-10T13:59', 10); // 이미 지난 상담
    const none = await consult(planner, '2027-01-10T14:05', null); // 알림 없음
    const dueB = await consult(ownerB, '2027-01-10T14:05', 10);
    const rows = await claim();
    expect(rows.map((r) => r.consultation_id).sort()).toEqual([due, dueB].sort());
    const a = rows.find((r) => r.consultation_id === due)!;
    expect(Object.keys(a).sort()).toEqual(['at', 'consultation_id', 'remind_minutes', 'stage', 'subscriptions']);
    expect(a).toMatchObject({ stage: 'first_meeting', remind_minutes: 30, subscriptions: [{ endpoint: ep('pa-1'), p256dh: KEY, auth: AUTH }] });
    expect(await claim()).toEqual([]);
    // 14:20 이 되면 다음 것
    expect((await claim('2027-01-10T05:20:00Z')).map((r) => r.consultation_id)).toEqual([notYet]);
    expect([past, none]).toHaveLength(2);
  });

  it('상담 시각을 바꾸면 새로 알리고, 취소·삭제·받을 기기 없음은 보내지 않는다', SLOW, async () => {
    const id = await consult(planner, '2027-01-11T14:20', 30);
    const at = '2027-01-11T05:00:00Z';
    expect((await claim(at)).map((r) => r.consultation_id)).toEqual([id]);
    await inTenant(t.db, planner, (tx) => tx.execute(sql`update app.consultation set at = '2027-01-11T14:25' where id = ${id}`));
    expect((await claim(at)).map((r) => r.consultation_id)).toEqual([id]);
    const canceled = await consult(planner, '2027-01-12T14:20', 30);
    await inTenant(t.db, planner, (tx) => tx.execute(sql`update app.consultation set status = 'canceled' where id = ${canceled}`));
    const noDevice = await consult(owner, '2027-01-12T14:10', 30);
    expect(await claim('2027-01-12T05:00:00Z')).toEqual([]);
    expect(noDevice).toBeTruthy();
  });

  it('퇴사한 설계사에게는 보내지 않는다', SLOW, async () => {
    const id = await consult(planner, '2027-01-13T14:20', 30);
    await t.pg.query(`update app.membership set status = 'left' where tenant_id = $1 and user_id = $2`, [TA, PA]);
    expect(await claim('2027-01-13T05:00:00Z')).toEqual([]);
    await t.pg.query(`update app.membership set status = 'active' where tenant_id = $1 and user_id = $2`, [TA, PA]);
    expect(id).toBeTruthy();
  });

  it('없는 구독은 지우고, 부른 쪽 문맥은 그대로다', SLOW, async () => {
    const after = await inTenant(t.db, ownerB, async (tx) => {
      const n = (await tx.execute<{ n: number }>(sql`select app.push_subscription_gone(${ep('pa-1')}) as n`)).rows[0]!.n;
      const s = (await tx.execute<{ t: string; j: string }>(
        sql`select current_setting('app.tenant_id', true) as t, current_setting('app.push_job', true) as j`,
      )).rows[0]!;
      return { n, ...s };
    });
    expect(after).toEqual({ n: 1, t: TB, j: '' });
    const left = await inTenant(t.db, planner, async (tx) => (await tx.execute(sql`select 1 from app.push_subscription`)).rows);
    expect(left).toEqual([]);
  });

  it('bz_app 은 보낸 알림 기록을 직접 못 읽는다', SLOW, async () => {
    await expectPgError(
      inTenant(t.db, planner, (tx) => tx.execute(sql`select * from app.consultation_reminder`)),
      '42501',
    );
  });

  it('보안 불변식 위반 없음(RLS FORCE·소유자·DEFINER search_path·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
