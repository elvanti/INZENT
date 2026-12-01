// 테넌트 해지 흐름(S08). 근거: plan/schema.md app.tenant.status(active·suspended·closing·closed),
// closing_requested_at, purge_after(해지 유예 종료 → 파기). 반출은 유예 중 본인 기기 브라우저에서(D-024).
import { parseKstTime, requireKstTime } from '../time/kst.js';
import { RETENTION_DEFAULTS } from './claims.js';

export interface RetentionTenant {
  status: 'active' | 'suspended' | 'closing' | 'closed';
  closingRequestedAt: string | null;
  purgeAfter: string | null;
}

type TenantResult =
  { ok: true; tenant: RetentionTenant } | { ok: false; reason: 'bad_state' | 'grace_over' | 'not_due' | 'bad_grace' };
const DAY = 86_400_000;

/** 해지 요청: active·suspended → closing, purge_after = 지금 + 유예일. */
export function requestTenantClosure(
  t: RetentionTenant,
  now: string,
  graceDays: number = RETENTION_DEFAULTS.tenantGraceDays,
): TenantResult {
  const n = requireKstTime(now);
  // 유예 없이 바로 파기되지 않게 1일 이상 정수만
  if (!Number.isSafeInteger(graceDays) || graceDays < 1) return { ok: false, reason: 'bad_grace' };
  if (t.status !== 'active' && t.status !== 'suspended') return { ok: false, reason: 'bad_state' };
  return {
    ok: true,
    tenant: { status: 'closing', closingRequestedAt: now, purgeAfter: new Date(n + graceDays * DAY).toISOString() },
  };
}

export function tenantClosureStatus(
  t: RetentionTenant,
  now: string,
): { phase: 'active' | 'grace' | 'purge_due' | 'closed'; daysLeft: number | null; exportAllowed: boolean } {
  const n = requireKstTime(now);
  if (t.status === 'closed') return { phase: 'closed', daysLeft: null, exportAllowed: false };
  if (t.status !== 'closing') return { phase: 'active', daysLeft: null, exportAllowed: true };
  const p = parseKstTime(t.purgeAfter);
  // 파기 시각을 읽을 수 없으면 파기하지 않는다(유예로 본다).
  if (Number.isNaN(p)) return { phase: 'grace', daysLeft: null, exportAllowed: true };
  if (n >= p) return { phase: 'purge_due', daysLeft: 0, exportAllowed: false };
  return { phase: 'grace', daysLeft: Math.ceil((p - n) / DAY), exportAllowed: true };
}

/** 유예 중 취소: closing → active. 유예가 끝났으면 거부. */
export function cancelTenantClosure(t: RetentionTenant, now: string): TenantResult {
  const s = tenantClosureStatus(t, now);
  if (s.phase === 'purge_due') return { ok: false, reason: 'grace_over' };
  if (s.phase !== 'grace') return { ok: false, reason: 'bad_state' };
  return { ok: true, tenant: { status: 'active', closingRequestedAt: null, purgeAfter: null } };
}

/** 파기 잡이 끝난 뒤: closing(파기 시각 지남) → closed. */
export function completeTenantPurge(t: RetentionTenant, now: string): TenantResult {
  const s = tenantClosureStatus(t, now);
  if (s.phase === 'grace') return { ok: false, reason: 'not_due' };
  if (s.phase !== 'purge_due') return { ok: false, reason: 'bad_state' };
  return { ok: true, tenant: { ...t, status: 'closed' } };
}
