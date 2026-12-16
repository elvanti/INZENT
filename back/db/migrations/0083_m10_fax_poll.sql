-- 대기나 조회 실패가 반복돼도 한 묶음이 매번 앞자리를 차지하지 않는다.
ALTER TABLE app.claim_transmission ADD COLUMN last_polled_at timestamptz;
GRANT UPDATE (last_polled_at) ON app.claim_transmission TO bz_jobs;
CREATE INDEX claim_transmission_poll_order
  ON app.claim_transmission (tenant_id, (coalesce(last_polled_at, created_at)), id)
  WHERE channel = 'popbill_fax' AND status IN ('queued', 'sending');
