// 팩스 결과 확인(N19 팝빌). 열린 popbill_fax 전송 기록(queued·sending)마다 업체에 requestNo 로 묻고 끝난 결과를 기록한다.
// - sending → delivered|failed + 결과 코드. 과금 장수가 있으면 사용량(fax_page, 멱등 키 fax:<tenant>:<접수번호>)을 남긴다
// - queued(API 가 업체 응답을 못 받음): 업체에 있으면 접수 번호를 채워 sending(끝났으면 이어서 종결), 오래도록 없으면 failed(재시도 가능)
// - 조직마다 자기 팝빌 키(0048 설정)로 묻는다. 설정이 없는 조직은 건너뛴다(다시 저장하면 이어서 확인)
// - 업체 조회 실패(네트워크·5xx)는 그 건만 건너뛰고 다음 실행에 다시 묻는다. 한 테넌트가 실패해도 다른 테넌트는 처리한다
// 실행 역할: bz_jobs(popbill_fax 기록만 보고 상태·업체 칸만 바꾼다, 0047). 업체 호출 동안 트랜잭션을 쥐므로 배치를 작게 둔다.
import { setTimeout as sleep } from 'node:timers/promises';
import { faxDeliveredUsage } from '@inzent/shared';
import type { FaxResult, TenantFaxSetting, TenantFaxVendors } from '@inzent/server-core';
import { inJobTenant, type Sql } from '../sql.js';

export interface FaxPollReport {
  checked: number;
  delivered: number;
  failed: number;
  pending: number;
  /** 업체 조회·기록이 실패해 건너뛴 건(다음 실행에 다시 본다) */
  errors: number;
  failedTenants: number;
}

interface OpenRow {
  id: string;
  requestNo: string;
  status: 'queued' | 'sending';
  receiptNo: string | null;
  ageMs: number;
  /** 기록을 만든 팝빌 계정(0087 전 기록은 null = 지금 설정) */
  corpNum: string | null;
  testMode: boolean | null;
}

/** queued 인데 업체에 접수 기록이 이만큼 지나도록 없으면 업체가 받지 않은 것으로 본다 */
export const STALE_QUEUED_MS = 15 * 60_000;

export async function pollFaxOnce(
  db: Sql,
  vendors: TenantFaxVendors,
  opts: { batch?: number; staleQueuedMs?: number; role?: 'bz_jobs' } = {},
): Promise<FaxPollReport> {
  const batch = opts.batch ?? 50;
  const stale = opts.staleQueuedMs ?? STALE_QUEUED_MS;
  const report: FaxPollReport = { checked: 0, delivered: 0, failed: 0, pending: 0, errors: 0, failedTenants: 0 };
  const tenants = await inJobTenant(
    db,
    '',
    async () => (await db.query<{ id: string }>(`select id from app.tenant order by id`)).rows.map((r) => r.id),
    opts.role,
  );
  for (const tenantId of tenants) {
    const t = { checked: 0, delivered: 0, failed: 0, pending: 0, errors: 0 };
    try {
      await inJobTenant(
        db,
        tenantId,
        async () => {
          const setting = (
            await db.query<TenantFaxSetting>(
              'select link_id as "linkId", secret_sealed as "secretSealed", corp_num as "corpNum", sender_number as "senderNumber", test_mode as "testMode", updated_at::text as "updatedAt" from app.tenant_fax_setting',
            )
          ).rows[0];
          if (!setting) return;
          const rows = (
            await db.query<OpenRow>(
              `select id, request_no as "requestNo", status::text as status, vendor_receipt_no as "receiptNo",
                      vendor_corp_num as "corpNum", vendor_test_mode as "testMode",
                      (extract(epoch from now() - created_at) * 1000)::bigint::float8 as "ageMs"
                 from app.claim_transmission
                where channel = 'popbill_fax' and status in ('queued','sending')
                order by coalesce(last_polled_at,created_at),id limit $1 for no key update skip locked`,
              [batch],
            )
          ).rows;
          // 업체 조회가 실패해도 다음 회차에는 뒤의 전송을 먼저 확인한다.
          if (rows.length > 0)
            await db.query(
              'update app.claim_transmission set last_polled_at=clock_timestamp() where id=any($1::uuid[])',
              [rows.map((r) => r.id)],
            );
          for (const r of rows) {
            t.checked += 1;
            let res: FaxResult | null;
            try {
              // 보낸 계정으로 묻는다: 그 뒤 사업자번호를 바꿨어도 접수된 팩스를 "업체에 없음"으로 보고 실패 처리하지 않게
              const vendor = await vendors.open(tenantId, {
                ...setting,
                corpNum: r.corpNum ?? setting.corpNum,
                testMode: r.testMode ?? setting.testMode,
              });
              res = await vendor.result(r.requestNo);
            } catch {
              t.errors += 1;
              continue;
            }
            // 건마다 savepoint: 한 건의 DB 오류(동시 취소 등)가 같은 테넌트의 다른 결과 기록을 되돌리지 않게
            await db.query('savepoint fax_row');
            try {
              t[await settle(db, tenantId, r, res, stale)] += 1;
              await db.query('release savepoint fax_row');
            } catch {
              await db.query('rollback to savepoint fax_row');
              t.errors += 1;
            }
          }
        },
        opts.role,
      );
      for (const k of ['checked', 'delivered', 'failed', 'pending', 'errors'] as const) report[k] += t[k];
    } catch {
      report.failedTenants += 1;
    }
  }
  return report;
}

/** 한 건의 업체 결과를 기록하고 어디에 셀지 돌려준다 */
async function settle(
  db: Sql,
  tenantId: string,
  r: OpenRow,
  res: FaxResult | null,
  stale: number,
): Promise<'delivered' | 'failed' | 'pending'> {
  if (!res) {
    if (r.status !== 'queued' || r.ageMs <= stale) return 'pending';
    await setStatus(db, r.id, 'failed');
    return 'failed';
  }
  if (r.status === 'queued')
    await db.query(`update app.claim_transmission set vendor_receipt_no = $2, status = 'sending' where id = $1`, [
      r.id,
      res.receiptNo,
    ]);
  if (res.state === 'pending') return 'pending';
  await db.query(
    `update app.claim_transmission set status = $2::app.delivery_status, vendor_result_code = $3 where id = $1`,
    [r.id, res.state, res.resultCode],
  );
  await recordUsage(db, tenantId, res);
  return res.state;
}

const setStatus = (db: Sql, id: string, status: string) =>
  db.query(`update app.claim_transmission set status = $2::app.delivery_status where id = $1`, [id, status]);

/** 과금 장수만큼 사용량(실패여도 업체가 과금한 장수는 원가로 남긴다). 같은 접수 번호는 한 번만 */
async function recordUsage(db: Sql, tenantId: string, res: FaxResult): Promise<void> {
  if (res.chargedPages < 1) return;
  const u = faxDeliveredUsage({
    tenantId,
    receiptNo: res.receiptNo,
    pages: res.chargedPages,
    occurredAt: new Date().toISOString(),
  });
  if (!u.ok) return;
  const x = u.record;
  await db.query(
    `insert into app.usage_record (tenant_id, kind, qty, unit_cost_krw, ref_type, ref_id, period, idempotency_key, occurred_at)
     values ($1, 'fax_page', $2, $3, $4, $5, $6, $7, $8) on conflict (idempotency_key) do nothing`,
    [x.tenantId, x.qty, x.unitCostKrw, x.refType, x.refId, x.period, x.idempotencyKey, x.occurredAt],
  );
}

export async function runFaxPoll(
  db: Sql,
  vendors: TenantFaxVendors,
  opts: { loop: boolean; intervalMs: number; signal?: AbortSignal; onReport: (r: FaxPollReport) => void },
): Promise<void> {
  for (;;) {
    opts.onReport(await pollFaxOnce(db, vendors));
    if (!opts.loop || opts.signal?.aborted) return;
    try {
      await sleep(opts.intervalMs, undefined, { signal: opts.signal });
    } catch {
      return; // 중지 신호
    }
  }
}
