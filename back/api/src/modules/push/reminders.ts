// 상담 미리 알림 발송(0080). API 프로세스가 1분마다 부른다: 때가 된 상담을 DB 함수로 잡고(한 번만) 담당 설계사 브라우저로 보낸다.
// 여러 API 프로세스가 같이 돌아도 DB 가 한 곳에만 넘긴다. 보내다 실패한 알림은 다시 보내지 않는다(늦은 알림보다 없는 편이 낫다).
// 알림 문구에 고객 이름·연락처·메모를 넣지 않는다(잠금 화면에 보인다, 2026-12-16 사용자 결정).
import {
  CONSULT_REMIND_LABELS,
  CONSULT_STAGE_LABELS,
  type ConsultRemindMinutes,
  type ConsultStage,
} from '@inzent/shared';
import { sql } from 'drizzle-orm';
import type { PushMessage, PushSender, PushTarget } from '../../adapters/web-push/sender.js';
import { rowsOf, type DbRunner } from '../../db.js';

interface Due {
  consultation_id: string;
  /** 'YYYY-MM-DDTHH:mm'(현지 시각) */
  at: string;
  stage: ConsultStage;
  remind_minutes: ConsultRemindMinutes;
  subscriptions: PushTarget[];
}
export interface ReminderReport {
  due: number;
  sent: number;
  gone: number;
  failed: number;
}

/** 한국 날짜 'YYYY-MM-DD'(상담 시각이 한국 현지 시각이다) */
export const seoulDate = (now: Date) => new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);

/** 예: '오후 2:20 초회상담 (30분 전 알림)', 오늘이 아니면 '12월 17일 오후 2:20 …' */
export function reminderMessage(
  d: Pick<Due, 'consultation_id' | 'at' | 'stage' | 'remind_minutes'>,
  today: string,
): PushMessage {
  const h = Number(d.at.slice(11, 13));
  const m = d.at.slice(14, 16);
  const time = `${h < 12 ? '오전' : '오후'} ${h % 12 === 0 ? 12 : h % 12}:${m}`;
  const date = d.at.slice(0, 10);
  const when = date === today ? '' : `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일 `;
  return {
    title: '상담 일정 알림',
    body: `${when}${time} ${CONSULT_STAGE_LABELS[d.stage] ?? '상담'} (${CONSULT_REMIND_LABELS[d.remind_minutes] ?? ''} 알림)`,
    url: '/my?tab=schedule',
    tag: `consultation:${d.consultation_id}`,
  };
}

export async function sendDueReminders(
  db: DbRunner,
  push: PushSender,
  now: Date,
  limit = 200,
): Promise<ReminderReport> {
  const started = performance.now();
  const due = await db.anon(async (tx) =>
    rowsOf<Due>(
      await tx.execute(sql`select consultation_id, to_char(at, 'YYYY-MM-DD"T"HH24:MI') as at, stage, remind_minutes, subscriptions
                             from app.push_reminder_claim(${now.toISOString()}::timestamptz, ${limit})`),
    ),
  );
  const report: ReminderReport = { due: due.length, sent: 0, gone: 0, failed: 0 };
  const gone = new Set<string>();
  const today = seoulDate(now);
  for (const d of due) {
    const msg = reminderMessage(d, today);
    for (const s of d.subscriptions) {
      const valid = await db.anon(
        async (tx) =>
          rowsOf<{ valid: boolean }>(
            await tx.execute(sql`select app.push_reminder_valid(
        ${d.consultation_id}::uuid, ${d.at}::timestamp, ${d.stage}, ${d.remind_minutes},
        ${s.endpoint}, ${s.p256dh}, ${s.auth}) as valid`),
          )[0]?.valid,
      );
      const remaining = Date.parse(d.at + ':00+09:00') - now.getTime() - (performance.now() - started);
      const ttlSec = Math.min(d.remind_minutes * 60, 3600, Math.floor(remaining / 1000));
      if (!valid || ttlSec < 1) continue;
      const r = await push.send(s, msg, { ttlSec });
      report[r === 'sent' ? 'sent' : r === 'gone' ? 'gone' : 'failed'] += 1;
      if (r === 'gone') gone.add(s.endpoint);
    }
  }
  for (const endpoint of gone) await db.anon((tx) => tx.execute(sql`select app.push_subscription_gone(${endpoint})`));
  return report;
}

/** 1분마다 돌린다. 한 회차가 끝나기 전에는 다음 회차를 시작하지 않는다. 멈추는 함수를 돌려준다 */
export function startReminderLoop(
  db: DbRunner,
  push: PushSender,
  log: { info(o: object, m: string): void; error(o: object, m: string): void },
  intervalMs = 60_000,
): () => void {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const r = await sendDueReminders(db, push, new Date());
      if (r.due) log.info({ reminders: r }, '상담 알림 발송');
    } catch (e) {
      log.error(
        { err: { name: (e as Error)?.name, message: String((e as Error)?.message ?? '').slice(0, 200) } },
        '상담 알림 발송 실패',
      );
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
