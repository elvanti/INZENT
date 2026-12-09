import { describe, expect, it } from 'vitest';
import { PERMISSIONS, PLATFORM_ROLES, TENANT_ROLES } from '../src/roles.js';
import { RBAC_PERMISSIONS, RBAC_PERMISSION_NAMES, type RbacPermission } from '../src/rbac/catalog.js';
import { RBAC_ROLE_MATRIX, rolePermissionSeedRows } from '../src/rbac/matrix.js';
import { authorizeRole, roleCan } from '../src/rbac/authorize.js';
import { isSupportGrantActive, supportCan } from '../src/rbac/support.js';
import { canChangeMemberRole, roleCan as rootRoleCan } from '../src/index.js';

const sensitive = RBAC_PERMISSION_NAMES.filter((p) => RBAC_PERMISSIONS[p].sensitive);
const has = (role: string, p: string) => roleCan(role, p);

describe('권한 카탈로그', () => {
  it('이름은 자원.동작 형식이고 한국어 설명이 있음', () => {
    for (const p of RBAC_PERMISSION_NAMES) {
      expect(p).toMatch(/^[a-z_]+(\.[a-z_]+)+$/);
      expect(RBAC_PERMISSIONS[p].label).toMatch(/[가-힣]/);
    }
  });
  it('기존 claim.send 권한 이름을 그대로 포함', () => {
    expect(RBAC_PERMISSION_NAMES).toContain(PERMISSIONS.claimSend);
  });
  it('민감 권한은 모두 MFA 신선도 필요', () => {
    expect(sensitive.length).toBeGreaterThan(0);
    for (const p of sensitive) expect(RBAC_PERMISSIONS[p].mfa).toBe(true);
  });
  it('TOTP 게이트 대상(열람·전송·반출·기기 승인·분실 선언)은 MFA 필요', () => {
    for (const p of ['customer.sensitive.read', 'claim.send', 'tenant.export', 'device.approve', 'key.loss_declare'] as const) {
      expect(RBAC_PERMISSIONS[p].mfa).toBe(true);
    }
  });
});

describe('역할 매트릭스', () => {
  it('모든 역할이 정의되어 있고 카탈로그 밖 권한이 없음', () => {
    for (const r of [...TENANT_ROLES, ...PLATFORM_ROLES]) {
      expect(RBAC_ROLE_MATRIX[r]).toBeDefined();
      for (const p of RBAC_ROLE_MATRIX[r]) expect(RBAC_PERMISSION_NAMES).toContain(p);
    }
  });
  it('모든 권한은 적어도 한 역할이 가짐', () => {
    const granted = new Set(Object.values(RBAC_ROLE_MATRIX).flat());
    for (const p of RBAC_PERMISSION_NAMES.filter((x) => RBAC_PERMISSIONS[x].scope !== 'support')) {
      expect(granted.has(p), p).toBe(true);
    }
  });
  it('owner는 테넌트 권한 전부', () => {
    for (const p of RBAC_PERMISSION_NAMES.filter((x) => RBAC_PERMISSIONS[x].scope === 'tenant')) {
      expect(has('owner', p), p).toBe(true);
    }
  });
  it('admin은 해지·소유권 이전·결제 변경 불가', () => {
    for (const p of ['tenant.close', 'tenant.transfer_ownership', 'tenant.billing'] as const) expect(has('admin', p)).toBe(false);
    // D-030 1: admin = 비민감 관리만, key.loss_declare도 없다(DB 시드 0004와 같아야 한다)
    expect(has('admin', 'key.loss_declare')).toBe(false);
    expect(has('admin', 'member.invite')).toBe(true);
    expect(has('admin', 'audit.read')).toBe(true);
  });
  it('assistant는 작성 보조: 작성·수정은 되고 복호화·전송·삭제·평문 반출·링크 발송은 안 됨', () => {
    for (const p of ['customer.write', 'claim.write', 'policy.write', 'customer.import', 'consent.record'] as const) {
      expect(has('assistant', p), p).toBe(true);
    }
    for (const p of [
      ...sensitive,
      'claim.send',
      'claim.delete',
      'customer.delete',
      'claim.export_unmasked',
      'signing_link.send',
      'member.invite',
    ]) {
      expect(has('assistant', p), p).toBe(false);
    }
  });
  it('planner는 민감 열람·전송 가능, 멤버 관리·감사 전체 열람 불가', () => {
    expect(has('planner', 'customer.sensitive.read')).toBe(true);
    expect(has('planner', 'claim.send')).toBe(true);
    expect(has('planner', 'member.invite')).toBe(false);
    expect(has('planner', 'audit.read')).toBe(false);
    expect(has('planner', 'audit.read_self')).toBe(true);
  });
  it('플랫폼 역할은 민감 권한·테넌트 쓰기 권한이 없음', () => {
    for (const r of PLATFORM_ROLES) {
      for (const p of RBAC_ROLE_MATRIX[r]) {
        expect(RBAC_PERMISSIONS[p].sensitive, `${r} ${p}`).toBe(false);
        expect(RBAC_PERMISSIONS[p].scope, `${r} ${p}`).toBe('platform');
      }
    }
  });
});

describe('roleCan·authorizeRole', () => {
  it('모르는 역할·권한·빈 값은 false', () => {
    expect(roleCan('ghost', 'claim.send')).toBe(false);
    expect(roleCan('owner', 'claim.fly')).toBe(false);
    expect(roleCan('', '')).toBe(false);
    expect(roleCan('owner', 'toString')).toBe(false);
    expect(roleCan('constructor', 'claim.send')).toBe(false);
  });
  it('MFA 필요 권한은 mfaFresh가 true여야', () => {
    expect(authorizeRole({ role: 'planner', permission: 'claim.send', mfaFresh: false })).toEqual({
      allowed: false,
      reason: 'mfa_required',
    });
    expect(authorizeRole({ role: 'planner', permission: 'claim.send', mfaFresh: true })).toEqual({ allowed: true });
    expect(authorizeRole({ role: 'planner', permission: 'claim.write', mfaFresh: false })).toEqual({ allowed: true });
  });
  it('역할에 없으면 not_permitted, 모르는 권한은 unknown_permission', () => {
    expect(authorizeRole({ role: 'assistant', permission: 'claim.send', mfaFresh: true })).toEqual({
      allowed: false,
      reason: 'not_permitted',
    });
    expect(authorizeRole({ role: 'owner', permission: 'x.y', mfaFresh: true })).toEqual({
      allowed: false,
      reason: 'unknown_permission',
    });
    expect(authorizeRole({ role: 'ghost', permission: 'claim.read', mfaFresh: true })).toEqual({
      allowed: false,
      reason: 'unknown_role',
    });
  });
});

describe('rolePermissionSeedRows', () => {
  it('ref.role_permission 시드: 역할·권한 쌍, 중복 없음, 정렬', () => {
    const rows = rolePermissionSeedRows();
    const keys = rows.map((r) => `${r.role}:${r.permission}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(keys);
    expect(rows).toContainEqual({ role: 'planner', permission: 'claim.send' as RbacPermission });
    expect(rows.length).toBe(Object.values(RBAC_ROLE_MATRIX).reduce((n, ps) => n + ps.length, 0));
  });
});


const GRANT = {
  id: 'g1',
  tenantId: 't1',
  staffUserId: 's1',
  approvedBy: 'u-owner',
  reason: '엑셀 등록 오류 문의',
  startsAt: '2026-11-18T09:00',
  expiresAt: '2026-11-18T18:00',
  revokedAt: null,
};
const ctx = { tenantId: 't1', staffUserId: 's1', now: '2026-11-18T12:00' };

describe('대리 접속(support_access_grant)', () => {
  it('기간 안·같은 테넌트·같은 직원이면 유효', () => {
    expect(isSupportGrantActive(GRANT, ctx)).toBe(true);
  });
  it('시작 전·만료 시각과 같음·철회됨·다른 테넌트·다른 직원은 무효', () => {
    expect(isSupportGrantActive(GRANT, { ...ctx, now: '2026-11-18T08:59' })).toBe(false);
    expect(isSupportGrantActive(GRANT, { ...ctx, now: '2026-11-18T18:00' })).toBe(false);
    expect(isSupportGrantActive({ ...GRANT, revokedAt: '2026-11-18T11:00' }, ctx)).toBe(false);
    expect(isSupportGrantActive({ ...GRANT, revokedAt: '2026-11-18T13:00' }, ctx)).toBe(true);
    expect(isSupportGrantActive(GRANT, { ...ctx, tenantId: 't2' })).toBe(false);
    expect(isSupportGrantActive(GRANT, { ...ctx, staffUserId: 's2' })).toBe(false);
  });
  it('날짜를 읽을 수 없거나 승인자·사유가 비었거나 만료가 시작보다 앞서면 무효', () => {
    expect(isSupportGrantActive({ ...GRANT, expiresAt: 'later' }, ctx)).toBe(false);
    expect(isSupportGrantActive({ ...GRANT, revokedAt: 'x' }, ctx)).toBe(false);
    expect(isSupportGrantActive({ ...GRANT, approvedBy: '' }, ctx)).toBe(false);
    expect(isSupportGrantActive({ ...GRANT, reason: ' ' }, ctx)).toBe(false);
    expect(isSupportGrantActive({ ...GRANT, startsAt: '2026-11-18T19:00' }, { ...ctx, now: '2026-11-18T18:30' })).toBe(false);
    expect(() => isSupportGrantActive(GRANT, { ...ctx, now: 'x' })).toThrow(RangeError);
  });
  it('supportCan: 승인 중에만 support.tenant.read, 민감·쓰기 권한은 승인이 있어도 불가', () => {
    expect(supportCan('support', 'support.tenant.read', [GRANT], ctx)).toBe(true);
    expect(supportCan('support', 'support.tenant.read', [], ctx)).toBe(false);
    expect(supportCan('support', 'customer.sensitive.read', [GRANT], ctx)).toBe(false);
    expect(supportCan('support', 'claim.write', [GRANT], ctx)).toBe(false);
    expect(supportCan('operator', 'support.tenant.read', [GRANT], ctx)).toBe(false);
    expect(supportCan('support', 'platform.tenant.read', [], ctx)).toBe(true);
  });
});

describe('루트 export', () => {
  it('@inzent/shared에서 roleCan을 가져올 수 있음', () => {
    expect(rootRoleCan('owner', 'claim.send')).toBe(true);
  });
});

describe('리뷰 반영', () => {
  it('카탈로그·매트릭스·역할 목록은 동결되어 실행 중에 바꿀 수 없음', () => {
    expect(Object.isFrozen(RBAC_PERMISSIONS)).toBe(true);
    expect(Object.isFrozen(RBAC_PERMISSIONS['claim.send'])).toBe(true);
    expect(Object.isFrozen(RBAC_ROLE_MATRIX)).toBe(true);
    expect(Object.isFrozen(RBAC_ROLE_MATRIX.planner)).toBe(true);
    expect(Object.isFrozen(RBAC_PERMISSION_NAMES)).toBe(true);
    expect(() => (RBAC_ROLE_MATRIX.assistant as string[]).push('customer.sensitive.read')).toThrow(TypeError);
    expect(roleCan('assistant', 'customer.sensitive.read')).toBe(false);
  });
  it('support.tenant.read는 역할 표·시드에 없고 authorizeRole은 승인 확인 경로(grant_required)로 돌려보냄', () => {
    expect(roleCan('support', 'support.tenant.read')).toBe(false);
    expect(rolePermissionSeedRows().some((r) => r.permission === 'support.tenant.read')).toBe(false);
    expect(authorizeRole({ role: 'support', permission: 'support.tenant.read', mfaFresh: true })).toEqual({
      allowed: false,
      reason: 'grant_required',
    });
    expect(RBAC_PERMISSIONS['support.tenant.read'].scope).toBe('support');
  });
  it('admin은 민감 권한 없음(schema owner_scope: 비민감 열람, 복호화 불가)', () => {
    for (const p of sensitive) expect(has('admin', p), p).toBe(false);
    expect(has('admin', 'customer.read')).toBe(true);
    expect(has('admin', 'member.manage')).toBe(true);
  });
});

describe('역할 변경 규칙 canChangeMemberRole(R03a, #19 B1·D-030 2)', () => {
  const base = { actorUserId: 'me', targetUserId: 'other' };
  const check = (actorRole: string, targetCurrentRole: string, nextRole: string, over: Partial<typeof base> = {}) =>
    canChangeMemberRole({ ...base, ...over, actorRole, targetCurrentRole, nextRole });
  it('owner는 admin·planner·assistant 사이를 바꿀 수 있다', () => {
    for (const [from, to] of [
      ['planner', 'admin'],
      ['admin', 'assistant'],
      ['assistant', 'planner'],
    ])
      expect(check('owner', from!, to!)).toEqual({ allowed: true });
  });
  it('admin은 planner↔assistant만', () => {
    expect(check('admin', 'planner', 'assistant')).toEqual({ allowed: true });
    expect(check('admin', 'assistant', 'planner')).toEqual({ allowed: true });
    expect(check('admin', 'planner', 'admin')).toEqual({ allowed: false, reason: 'admin_scope' });
    expect(check('admin', 'admin', 'planner')).toEqual({ allowed: false, reason: 'admin_scope' });
  });
  it('owner 역할은 이 경로로 주거나 뺄 수 없다(마지막 owner 강등 포함)', () => {
    expect(check('admin', 'owner', 'planner')).toEqual({ allowed: false, reason: 'owner_transfer_only' });
    expect(check('admin', 'planner', 'owner')).toEqual({ allowed: false, reason: 'owner_transfer_only' });
    expect(check('owner', 'admin', 'owner')).toEqual({ allowed: false, reason: 'owner_transfer_only' });
    expect(check('owner', 'owner', 'admin', { targetUserId: 'other-owner' })).toEqual({
      allowed: false,
      reason: 'owner_transfer_only',
    });
  });
  it('팀장 역할은 이 경로로 주거나 뺄 수 없다(팀장 임명으로만, 0053)', () => {
    expect(check('owner', 'planner', 'team_lead')).toEqual({ allowed: false, reason: 'team_lead_appoint_only' });
    expect(check('owner', 'team_lead', 'planner')).toEqual({ allowed: false, reason: 'team_lead_appoint_only' });
    expect(check('admin', 'team_lead', 'assistant')).toEqual({ allowed: false, reason: 'team_lead_appoint_only' });
  });
  it('자기 역할은 바꿀 수 없다(owner 자기 강등 포함)', () => {
    expect(check('owner', 'owner', 'admin', { targetUserId: 'me' })).toEqual({ allowed: false, reason: 'self_change' });
    expect(check('admin', 'admin', 'planner', { targetUserId: 'me' })).toEqual({ allowed: false, reason: 'self_change' });
  });
  it('member.manage가 없는 역할·모르는 역할은 거부', () => {
    for (const r of ['planner', 'assistant', 'operator', 'support', 'nope'])
      expect(check(r, 'assistant', 'planner')).toEqual({ allowed: false, reason: 'not_permitted' });
    expect(check('owner', 'planner', 'nope')).toEqual({ allowed: false, reason: 'unknown_role' });
    expect(check('owner', 'operator', 'planner')).toEqual({ allowed: false, reason: 'unknown_role' });
  });
});
