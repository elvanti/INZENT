// 대리 접속(support_access_grant): 테넌트 승인 + 기간 제한(schema §2, S02). 승인 중에도 비민감 읽기만.
import { parseKstTime, requireKstTime } from '../time/kst.js';
import { roleCan } from './authorize.js';

export interface SupportAccessGrant {
  id: string;
  tenantId: string;
  staffUserId: string;
  approvedBy: string;
  reason: string;
  startsAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

/** startsAt ≤ now < expiresAt, 철회 전, 같은 테넌트·같은 직원, 승인자·사유가 있을 때만 유효. 애매하면 무효. */
export function isSupportGrantActive(
  grant: SupportAccessGrant,
  ctx: { tenantId: string; staffUserId: string; now: string },
): boolean {
  const n = requireKstTime(ctx.now);
  const start = parseKstTime(grant.startsAt);
  const end = parseKstTime(grant.expiresAt);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return false;
  if (grant.revokedAt !== null) {
    const r = parseKstTime(grant.revokedAt);
    if (Number.isNaN(r) || r <= n) return false;
  }
  if (!grant.approvedBy || !grant.reason?.trim()) return false;
  if (grant.tenantId !== ctx.tenantId || grant.staffUserId !== ctx.staffUserId) return false;
  return start <= n && n < end;
}

/** 플랫폼 역할의 권한 판정. support.tenant.read는 그 테넌트에 대한 유효한 승인이 있어야 한다. */
export function supportCan(
  role: string,
  permission: string,
  grants: SupportAccessGrant[],
  ctx: { tenantId: string; staffUserId: string; now: string },
): boolean {
  if (permission === 'support.tenant.read') {
    return role === 'support' && grants.some((g) => isSupportGrantActive(g, ctx));
  }
  if (role !== 'support' && role !== 'operator') return false;
  return roleCan(role, permission);
}
