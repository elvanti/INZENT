import { describe, expect, it } from 'vitest';
import {
  RETENTION_DEFAULTS,
  claimRetentionUntil,
  planRetentionPurge,
  type RetentionClaim,
  type RetentionFile,
} from '../src/retention/claims.js';
import {
  cancelTenantClosure,
  completeTenantPurge,
  requestTenantClosure,
  tenantClosureStatus,
  type RetentionTenant,
} from '../src/retention/tenant.js';
import { planRetentionPurge as rootPlan } from '../src/index.js';

const NOW = '2026-11-18T10:00';

describe('claimRetentionUntil', () => {
  it('생성 시각의 한국 날짜 + 3년, 2월 29일은 평년 2월 28일', () => {
    expect(RETENTION_DEFAULTS).toEqual({ claimYears: 3, tenantGraceDays: 30 });
    expect(claimRetentionUntil('2023-11-18T10:00')).toBe('2026-11-18');
    expect(claimRetentionUntil('2023-11-17T15:30Z')).toBe('2026-11-18');
    expect(claimRetentionUntil('2024-02-29T09:00')).toBe('2027-02-28');
    expect(claimRetentionUntil('2024-02-29T09:00', 4)).toBe('2028-02-29');
    expect(claimRetentionUntil('x')).toBeNull();
  });
});

const claim = (id: string, over: Partial<RetentionClaim> = {}): RetentionClaim => ({
  id,
  status: 'sent',
  retentionUntil: '2026-11-17',
  deletedAt: null,
  purgedAt: null,
  ...over,
});
const file = (id: string, over: Partial<RetentionFile> = {}): RetentionFile => ({
  id,
  claimId: null,
  retentionUntil: '2026-11-17',
  purgedAt: null,
  ...over,
});

describe('planRetentionPurge', () => {
  it('보관 만료일 다음 날부터 후보, 당일은 아직 보관', () => {
    const r = planRetentionPurge({ claims: [claim('c1'), claim('c2', { retentionUntil: '2026-11-18' })], files: [], now: NOW });
    expect(r.claims.purge).toEqual(['c1']);
    expect(r.claims.held).toEqual([]);
  });
  it('진행 중 청구는 보류, 종료·삭제된 청구는 후보, 이미 파기·보관일 없음은 제외', () => {
    const r = planRetentionPurge({
      claims: [
        claim('a', { status: 'sending' }),
        claim('b', { status: 'draft', deletedAt: '2026-01-01T00:00' }),
        claim('c', { status: 'canceled' }),
        claim('d', { purgedAt: '2026-11-01T00:00' }),
        claim('e', { retentionUntil: null }),
        claim('f', { retentionUntil: '2026-13-01' }),
      ],
      files: [],
      now: NOW,
    });
    expect(r.claims.purge).toEqual(['b', 'c']);
    expect(r.claims.held).toEqual([
      { id: 'a', reason: 'in_progress' },
      { id: 'f', reason: 'bad_date' },
    ]);
  });
  it('파일: 연결된 청구가 남아 있으면 보류, 청구도 이번에 파기되면 함께 후보, 보관일 없는 파일은 제외', () => {
    const r = planRetentionPurge({
      claims: [claim('gone'), claim('kept', { retentionUntil: '2027-01-01' })],
      files: [file('f1', { claimId: 'gone' }), file('f2', { claimId: 'kept' }), file('f3'), file('f4', { retentionUntil: null }), file('f5', { claimId: 'unknown' })],
      now: NOW,
    });
    expect(r.files.purge).toEqual(['f1', 'f3']);
    expect(r.files.held).toEqual([
      { id: 'f2', reason: 'claim_retained' },
      { id: 'f5', reason: 'claim_retained' },
    ]);
  });
  it('now 오류는 RangeError, 루트 export', () => {
    expect(() => planRetentionPurge({ claims: [], files: [], now: 'x' })).toThrow(RangeError);
    expect(rootPlan({ claims: [], files: [], now: NOW }).claims.purge).toEqual([]);
  });
});

const tenant = (over: Partial<RetentionTenant> = {}): RetentionTenant => ({
  status: 'active',
  closingRequestedAt: null,
  purgeAfter: null,
  ...over,
});
const reason = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason);

describe('해지 흐름', () => {
  it('요청: closing, 유예 30일 뒤 purge_after(UTC 표기)', () => {
    const r = requestTenantClosure(tenant(), NOW);
    expect(r).toEqual({ ok: true, tenant: { status: 'closing', closingRequestedAt: NOW, purgeAfter: '2026-12-18T01:00:00.000Z' } });
    expect(reason(requestTenantClosure(tenant({ status: 'closed' }), NOW))).toBe('bad_state');
    expect(reason(requestTenantClosure(tenant({ status: 'closing' }), NOW))).toBe('bad_state');
  });
  it('상태: 유예 중(남은 일수·반출 가능) → 유예 끝나면 purge_due(반출 불가)', () => {
    const t = (requestTenantClosure(tenant(), NOW) as { tenant: RetentionTenant }).tenant;
    expect(tenantClosureStatus(t, '2026-11-20T10:00')).toEqual({ phase: 'grace', daysLeft: 28, exportAllowed: true });
    expect(tenantClosureStatus(t, '2026-12-18T09:59')).toMatchObject({ phase: 'grace', daysLeft: 1 });
    expect(tenantClosureStatus(t, '2026-12-18T10:00')).toEqual({ phase: 'purge_due', daysLeft: 0, exportAllowed: false });
    expect(tenantClosureStatus(tenant(), NOW)).toEqual({ phase: 'active', daysLeft: null, exportAllowed: true });
    expect(tenantClosureStatus(tenant({ status: 'closed' }), NOW)).toEqual({ phase: 'closed', daysLeft: null, exportAllowed: false });
  });
  it('closing인데 purge_after를 읽을 수 없으면 파기하지 않음(grace로 보고 남은 일수 모름)', () => {
    expect(tenantClosureStatus(tenant({ status: 'closing', purgeAfter: null }), NOW)).toEqual({ phase: 'grace', daysLeft: null, exportAllowed: true });
  });
  it('취소는 유예 중에만, 파기 완료는 purge_due에서만', () => {
    const t = (requestTenantClosure(tenant(), NOW) as { tenant: RetentionTenant }).tenant;
    expect(cancelTenantClosure(t, '2026-11-20T10:00')).toEqual({ ok: true, tenant: tenant() });
    expect(reason(cancelTenantClosure(t, '2026-12-19T10:00'))).toBe('grace_over');
    expect(reason(completeTenantPurge(t, '2026-11-20T10:00'))).toBe('not_due');
    expect(completeTenantPurge(t, '2026-12-19T10:00')).toEqual({ ok: true, tenant: { ...t, status: 'closed' } });
    expect(reason(completeTenantPurge(tenant({ status: 'closing', purgeAfter: null }), NOW))).toBe('not_due');
  });
});

describe('리뷰 반영', () => {
  it('끝난 상태(sent·canceled)만 후보, failed·모르는 상태는 보류', () => {
    const r = planRetentionPurge({
      claims: [claim('s', { status: 'sent' }), claim('x', { status: 'canceled' }), claim('f', { status: 'failed' }), claim('q', { status: 'queued' as never })],
      files: [],
      now: NOW,
    });
    expect(r.claims.purge).toEqual(['s', 'x']);
    expect(r.claims.held).toEqual([
      { id: 'f', reason: 'in_progress' },
      { id: 'q', reason: 'unknown_status' },
    ]);
  });
  it('유예 일수는 1 이상 정수만(0·음수·NaN 거부)', () => {
    for (const g of [0, -1, Number.NaN, Infinity, 1.5]) {
      expect(reason(requestTenantClosure(tenant(), NOW, g)), String(g)).toBe('bad_grace');
    }
    expect(reason(requestTenantClosure(tenant(), NOW, 7))).toBe('ok');
  });
});
