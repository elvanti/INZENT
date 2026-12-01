// 트랜잭션 아웃박스 디스패처(E2, TASK-017). 도메인 트랜잭션이 함께 넣은 app.outbox_event를 처리하고 dispatched_at을 찍는다.
// 전달 보장: 최소 1회(at-least-once) — 처리 후 표시 전에 죽으면 다시 처리한다. 그래서 핸들러는 event.id로 멱등이어야 한다.
// 동시 실행: 행 잠금(FOR UPDATE SKIP LOCKED)으로 두 디스패처가 같은 이벤트를 동시에 잡지 않는다.
// 실패: attempts +1, last_error(오류 이름·짧은 메시지만 — payload·개인정보 금지). maxAttempts에 닿으면 더 잡지 않는다(사람이 확인).
// - 이벤트마다 savepoint: 처리기가 DB 오류로 트랜잭션을 중단시켜도 그 이벤트만 되돌리고 attempts 를 기록한 뒤 다음 이벤트로 간다.
// - 처리기 없는 종류는 잡지 않고(배치를 차지해 뒤 이벤트를 막지 않게) 따로 센다.
// - 한 테넌트가 실패해도 다른 테넌트는 처리한다(failedTenants 로 센다). 건수는 테넌트 트랜잭션이 커밋된 뒤에만 더한다(롤백분 제외).
// - 테넌트 목록 조회 자체가 실패하면(연결 끊김 등) 던진다: loop 도 끝나 프로세스가 종료되고 감독자가 다시 띄운다(연결 재수립).
// 실행 역할: bz_jobs(SELECT·dispatched_at·attempts·last_error UPDATE만), 테넌트마다 컨텍스트를 건다.
import { setTimeout as sleep } from 'node:timers/promises';
import { inJobTenant, type Sql } from '../sql.js';

export interface OutboxEvent {
  id: string;
  tenantId: string;
  type: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
  attempts: number;
}
export type OutboxHandler = (e: OutboxEvent) => Promise<void>;

export interface DispatchReport {
  dispatched: number;
  failed: number;
  skippedNoHandler: number;
  /** 트랜잭션째 실패한 테넌트 수(DB 오류 등). 그 테넌트 이벤트는 다음 실행에 다시 잡힌다 */
  failedTenants: number;
  /** 실패한 테넌트와 원인(오류 이름·메시지 앞부분, 값 없음). 실패가 있을 때만 */
  tenantErrors?: { tenantId: string; error: string }[];
}

const errText = (err: unknown) =>
  `${(err as Error)?.name ?? 'Error'}: ${String((err as Error)?.message ?? '').slice(0, 200)}`;

export async function dispatchOnce(
  db: Sql,
  handlers: Readonly<Record<string, OutboxHandler>>,
  opts: { batch?: number; maxAttempts?: number; role?: 'bz_jobs' } = {},
): Promise<DispatchReport> {
  const batch = opts.batch ?? 50;
  const maxAttempts = opts.maxAttempts ?? 8;
  const types = Object.keys(handlers);
  const report: DispatchReport = { dispatched: 0, failed: 0, skippedNoHandler: 0, failedTenants: 0 };
  // 테넌트 목록(bz_jobs는 app.tenant 전체 읽기 — 해지·파기 순회용 jobs_read 정책)
  const tenants = await inJobTenant(
    db,
    '',
    async () => (await db.query<{ id: string }>(`select id from app.tenant order by id`)).rows.map((r) => r.id),
    opts.role,
  );
  for (const tenantId of tenants) {
    const t = { dispatched: 0, failed: 0, skipped: 0 };
    try {
      await inJobTenant(
        db,
        tenantId,
        async () => {
          t.skipped = (
            await db.query<{ n: number }>(
              `select count(*)::int as n from app.outbox_event
                where dispatched_at is null and attempts < $1 and type <> all($2::text[])`,
              [maxAttempts, types],
            )
          ).rows[0]!.n;
          const rows = (
            await db.query<OutboxEvent & { tenant_id: string; aggregate_type: string; aggregate_id: string }>(
              `select id, tenant_id, type, aggregate_type, aggregate_id, payload, attempts from app.outbox_event
              where dispatched_at is null and attempts < $1 and type = any($3::text[])
              order by created_at limit $2 for update skip locked`,
              [maxAttempts, batch, types],
            )
          ).rows;
          for (const r of rows) {
            const e: OutboxEvent = {
              id: r.id,
              tenantId: r.tenant_id,
              type: r.type,
              aggregateType: r.aggregate_type,
              aggregateId: r.aggregate_id,
              payload: r.payload,
              attempts: r.attempts,
            };
            await db.query('savepoint outbox_event');
            try {
              await handlers[e.type]!(e);
              await db.query(`update app.outbox_event set dispatched_at = now() where id = $1`, [e.id]);
              await db.query('release savepoint outbox_event');
              t.dispatched += 1;
            } catch (err) {
              await db.query('rollback to savepoint outbox_event');
              await db.query(`update app.outbox_event set attempts = attempts + 1, last_error = $2 where id = $1`, [
                e.id,
                errText(err),
              ]);
              t.failed += 1;
            }
          }
        },
        opts.role,
      );
      report.dispatched += t.dispatched;
      report.failed += t.failed;
      report.skippedNoHandler += t.skipped;
    } catch (err) {
      report.failedTenants += 1;
      (report.tenantErrors ??= []).push({ tenantId, error: errText(err) });
    }
  }
  return report;
}

/**
 * 등록된 처리기. 프로덕션 생산자가 0건이라 비어 있다(refactor/outbox-status.md, R46: 운영 worker 비활성 권고).
 * 생산자를 붙일 때 생산자·처리기·worker 활성화를 같은 TASK에서 넣는다.
 */
const HANDLERS: Readonly<Record<string, OutboxHandler>> = {};

/**
 * outbox:dispatch 명령: 한 번 처리하거나(loop=false) signal이 끊길 때까지 intervalMs마다 처리한다. 처리기 없는 이벤트는 경고만.
 * 회차가 통째로 실패하면(DB 연결 끊김 등) 던진다 — 연결이 하나라 같은 연결로 재시도해도 회복되지 않는다.
 */
export async function runDispatch(
  db: Sql,
  opts: {
    loop: boolean;
    intervalMs: number;
    signal?: AbortSignal;
    onReport: (r: DispatchReport) => void;
  },
): Promise<void> {
  for (;;) {
    opts.onReport(await dispatchOnce(db, HANDLERS));
    if (!opts.loop || opts.signal?.aborted) return;
    try {
      await sleep(opts.intervalMs, undefined, { signal: opts.signal });
    } catch {
      return; // 중지 신호
    }
  }
}
