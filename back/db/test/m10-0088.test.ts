import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freshDb, SLOW, type TestDb } from './harness';
import { ctx, inTenant, PA, SEED_M2, TA } from './fixtures-m2';
import { invariantViolations } from './invariants';

// 0088: 보낸 상담 알림 기록은 알릴 시각이 2일 지나면 지운다(하루 한 번 app.push_reminder_prune). 지운 뒤에도 다시 보내지 않는다
let t: TestDb;
beforeAll(async () => {
  t = await freshDb();
  await t.pg.exec(SEED_M2);
}, 60_000);
afterAll(async () => {
  await t.pg.close();
});

const planner = ctx(TA, PA, 'planner');
const asApp = <T>(fn: (tx: Parameters<Parameters<typeof t.db.transaction>[0]>[0]) => Promise<T>) =>
  t.db.transaction(async (tx) => {
    await tx.execute(sql`set local role bz_app`);
    return fn(tx);
  });
const claim = (now: string) =>
  asApp(async (tx) => (await tx.execute(sql`select consultation_id from app.push_reminder_claim(${now}::timestamptz, 100)`)).rows);
const prune = (now: string) =>
  asApp(async (tx) => (await tx.execute<{ n: number }>(sql`select app.push_reminder_prune(${now}::timestamptz) as n`)).rows[0]!.n);
const sentCount = async () => (await t.pg.query<{ n: number }>(`select count(*)::int n from app.consultation_reminder`)).rows[0]!.n;

describe('0088 보낸 알림 기록 정리', () => {
  it('알릴 시각이 2일 지난 줄만 지우고, 지운 상담은 다시 보내지 않는다', SLOW, async () => {
    await inTenant(t.db, planner, async (tx) => {
      await tx.execute(sql`insert into app.push_subscription (tenant_id, user_id, endpoint, p256dh, auth)
                           values (${TA}, ${PA}, 'https://fcm.googleapis.com/fcm/send/p', ${'B' + 'x'.repeat(86)}, ${'a'.repeat(22)})`);
      for (const at of ['2027-01-10T14:20', '2027-01-12T14:20'])
        await tx.execute(sql`insert into app.consultation (tenant_id, planner_user_id, customer_name, stage, at, remind_minutes, created_by_user_id)
                             values (${TA}, ${PA}, '김예시', 'first_meeting', ${at}::timestamp, 30, ${PA})`);
    });
    expect(await claim('2027-01-10T05:00:00Z')).toHaveLength(1); // 1/10 13:50 알림
    expect(await claim('2027-01-12T05:00:00Z')).toHaveLength(1); // 1/12 13:50 알림
    expect(await sentCount()).toBe(2);

    expect(await prune('2027-01-12T04:00:00Z')).toBe(0); // 1/12 13:00: 1/10 13:50 은 아직 2일이 안 됐다
    expect(await prune('2027-01-12T05:00:00Z')).toBe(1); // 1/12 14:00: 1/10 13:50 은 2일 지났다
    expect(await sentCount()).toBe(1);
    expect(await claim('2027-01-12T05:00:00Z')).toEqual([]);
  });

  it('보안 불변식 위반 없음(RLS FORCE·소유자·DEFINER search_path·PUBLIC EXECUTE)', SLOW, async () => {
    expect(await invariantViolations(t.pg)).toEqual([]);
  });
});
