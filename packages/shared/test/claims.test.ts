import { describe, expect, it } from 'vitest';
import {
  CLAIM_STATUSES,
  CLAIM_TRANSITIONS,
  aggregateClaimStatus,
  canDeleteClaim,
  canEditClaim,
  canSendClaim,
  canTransitionTarget,
  canViewClaim,
  claimExportRows,
  claimRowsToCsv,
  claimTabOf,
  customerClaimHistory,
  filterClaims,
  filterVisibleClaims,
  maskClaimName,
  nextClaimStatuses,
  parseClaimAmount,
  planBulkSend,
  prepareReclaim,
  reclaimChain,
  softDeleteClaim,
  summarizeClaims,
  transitionClaim,
  updateClaimNotes,
  type ClaimRecord,
  type ClaimStatus,
  type ClaimViewer,
} from '../src/index.js';

const T1 = 'tenant-1';
const AT = '2026-11-17T14:00';
let seq = 0;

const claim = (p: Partial<ClaimRecord> = {}): ClaimRecord => {
  seq++;
  return {
    id: `cl${seq}`,
    tenantId: T1,
    ownerUserId: 'p1',
    createdByUserId: 'p1',
    claimNo: seq,
    line: 'non_life',
    templateId: 'tpl-nonlife-1',
    status: 'draft',
    signMode: 'in_person',
    source: 'planner',
    reclaimOfId: null,
    insuredCustomerId: 'cu1',
    insuredName: '홍길동',
    accidentType: 'disease',
    accidentDate: '2026-11-01',
    values: { claim_item: '실비-통원' },
    targets: [{ seq: 1, insurerId: 10, insurerName: '삼성화재', status: 'pending' }],
    memo: '',
    paidAmountKrw: null,
    paidAt: null,
    submittedAt: null,
    completedAt: null,
    createdAt: `2026-11-${String(seq).padStart(2, '0')}T10:00`,
    updatedAt: '2026-11-01T10:00',
    deletedAt: null,
    version: 1,
    ...p,
  };
};

describe('상태 전이(§5-1)', () => {
  it('전이 표의 상태는 모두 DB enum 값', () => {
    for (const r of CLAIM_TRANSITIONS) {
      expect(CLAIM_STATUSES).toContain(r.from);
      expect(CLAIM_STATUSES).toContain(r.to);
    }
    expect(CLAIM_TRANSITIONS).toHaveLength(17);
  });

  it('sent·canceled 는 종단', () => {
    expect(nextClaimStatuses('sent')).toEqual([]);
    expect(nextClaimStatuses('canceled')).toEqual([]);
  });

  it('문서 준비는 crypto 경로만', () => {
    expect(nextClaimStatuses('signed')).toEqual(['draft', 'canceled']);
    expect(nextClaimStatuses('signed', 'crypto')).toEqual(['draft', 'document_ready', 'canceled']);
    const c = claim({ status: 'signed' });
    expect(transitionClaim(c, 'document_ready', { actorUserId: 'p1', at: AT })).toEqual({
      ok: false,
      error: 'crypto_only',
    });
    const r = transitionClaim(c, 'document_ready', { actorUserId: 'p1', actorKind: 'crypto', at: AT });
    expect(r.ok && r.history.actorKind).toBe('crypto');
  });

  it('전체 흐름: 작성 → 서명 → 문서 → 전송 → 완료, 시각·버전·이력', () => {
    let c = claim();
    const steps: [ClaimStatus, 'planner' | 'crypto'][] = [
      ['signed', 'planner'],
      ['document_ready', 'crypto'],
      ['sending', 'planner'],
      ['sent', 'planner'],
    ];
    const history = [];
    for (const [to, kind] of steps) {
      const r = transitionClaim(c, to, { actorUserId: 'p1', actorKind: kind, at: `${AT}:${to}` });
      if (!r.ok) throw new Error(r.error);
      history.push(r.history);
      c = r.claim;
    }
    expect(c.status).toBe('sent');
    expect(c.version).toBe(5);
    expect(c.submittedAt).toBe(`${AT}:sending`);
    expect(c.completedAt).toBe(`${AT}:sent`);
    expect(history.map((h) => `${h.fromStatus}>${h.toStatus}:${h.reason}`)).toEqual([
      'draft>signed:대면 서명 완료',
      'signed>document_ready:문서 생성·업로드',
      'document_ready>sending:전송 시작',
      'sending>sent:전송 완료',
    ]);
  });

  it('재시도해도 처음 전송 시각을 지킨다', () => {
    const c = claim({ status: 'failed', submittedAt: '2026-11-10T09:00' });
    const r = transitionClaim(c, 'sending', { actorUserId: 'p1', at: AT });
    expect(r.ok && r.claim.submittedAt).toBe('2026-11-10T09:00');
  });

  it('잘못된 전이·같은 상태·삭제 건 거부, 원본 불변', () => {
    const c = claim({ status: 'draft' });
    expect(transitionClaim(c, 'sent', { actorUserId: 'p1', at: AT })).toEqual({
      ok: false,
      error: 'illegal_transition',
    });
    expect(transitionClaim(c, 'draft', { actorUserId: 'p1', at: AT })).toEqual({ ok: false, error: 'same_status' });
    expect(transitionClaim(claim({ deletedAt: AT }), 'signed', { actorUserId: 'p1', at: AT })).toEqual({
      ok: false,
      error: 'deleted',
    });
    expect(transitionClaim(claim({ status: 'document_ready' }), 'canceled', { actorUserId: 'p1', at: AT }).ok).toBe(
      false,
    );
    transitionClaim(c, 'signed', { actorUserId: 'p1', at: AT });
    expect(c.status).toBe('draft');
  });

  it('대상 전이(§5-2)', () => {
    expect(canTransitionTarget('queued', 'canceled')).toBe(true);
    expect(canTransitionTarget('failed', 'queued')).toBe(true);
    expect(canTransitionTarget('sending', 'canceled')).toBe(false);
    expect(canTransitionTarget('delivered', 'failed')).toBe(false);
  });

  it('대상 상태 집계', () => {
    const t = (...s: ('pending' | 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled')[]) =>
      s.map((status) => ({ status }));
    expect(aggregateClaimStatus(t('delivered', 'delivered'))).toBe('sent');
    expect(aggregateClaimStatus(t('delivered', 'failed'))).toBe('partially_failed');
    expect(aggregateClaimStatus(t('failed', 'failed'))).toBe('failed');
    expect(aggregateClaimStatus(t('delivered', 'sending'))).toBe('sending');
    expect(aggregateClaimStatus(t('queued'))).toBe('sending');
    expect(aggregateClaimStatus(t('canceled', 'canceled'))).toBe('canceled');
    expect(aggregateClaimStatus(t('delivered', 'canceled'))).toBe('sent');
    expect(aggregateClaimStatus([])).toBe('canceled');
  });
});

describe('청구내역(F15)', () => {
  const list = [
    claim({ status: 'draft', insuredName: '김민준' }),
    claim({ status: 'signed' }),
    claim({ status: 'awaiting_signature' }),
    claim({
      status: 'failed',
      targets: [{ seq: 1, insurerId: 20, insurerName: '한화생명', status: 'failed' }],
      line: 'life',
    }),
    claim({ status: 'partially_failed' }),
    claim({ status: 'sent', paidAmountKrw: 120_000, paidAt: '2026-11-15' }),
    claim({ status: 'sent' }),
    claim({ status: 'sending' }),
    claim({ status: 'canceled' }),
    claim({ status: 'sent', deletedAt: AT }),
  ];

  it('탭 분류', () => {
    expect(claimTabOf('document_ready')).toBe('drafting');
    expect(claimTabOf('partially_failed')).toBe('failed');
    expect(claimTabOf('sending')).toBeNull();
    expect(claimTabOf('canceled')).toBeNull();
  });

  it('합계: 탭별 건수(삭제 제외), 지급액', () => {
    expect(summarizeClaims(list)).toEqual({
      tabCounts: { all: 9, drafting: 2, untact: 1, failed: 2, completed: 2 },
      paidCount: 1,
      paidTotalKrw: 120_000,
      unpaidSentCount: 1,
    });
  });

  it('필터: 탭·업권·보험사·검색(이름·번호·보험사), 최근순', () => {
    expect(filterClaims(list, { tab: 'failed' }).map((c) => c.status)).toEqual(['partially_failed', 'failed']);
    expect(filterClaims(list, { line: 'life' })).toHaveLength(1);
    expect(filterClaims(list, { insurerId: 20 })).toHaveLength(1);
    expect(filterClaims(list, { query: '김민' })).toHaveLength(1);
    expect(filterClaims(list, { query: '한화' })).toHaveLength(1);
    const no = list[2]!.claimNo;
    expect(filterClaims(list, { query: String(no) }).map((c) => c.claimNo)).toEqual([no]);
    expect(filterClaims(list).map((c) => c.status)[0]).toBe('canceled');
    expect(filterClaims(list, { from: '2026-11-08', to: '2026-11-09' })).toHaveLength(2);
  });

  it('고객상세 청구 이력(A07)', () => {
    const l = [
      claim({ insuredCustomerId: 'cuA' }),
      claim({ insuredCustomerId: 'cuB' }),
      claim({ insuredCustomerId: 'cuA', deletedAt: AT }),
    ];
    expect(customerClaimHistory(l, 'cuA').map((c) => c.id)).toEqual([l[0]!.id]);
  });

  it('메모는 언제든, 지급액은 청구 완료·일부 실패에서만', () => {
    const sent = claim({ status: 'sent' });
    const r = updateClaimNotes(
      sent,
      { memo: '  추가 서류 요청 받음 ', paidAmountKrw: 350_000, paidAt: '2026-11-20' },
      AT,
    );
    expect(r.ok && [r.claim.memo, r.claim.paidAmountKrw, r.claim.paidAt, r.claim.version]).toEqual([
      '추가 서류 요청 받음',
      350_000,
      '2026-11-20',
      2,
    ]);
    expect(updateClaimNotes(claim({ status: 'draft' }), { memo: '메모' }, AT).ok).toBe(true);
    expect(updateClaimNotes(claim({ status: 'draft' }), { paidAmountKrw: 1000 }, AT)).toEqual({
      ok: false,
      errors: ['paid_before_sent'],
    });
    expect(updateClaimNotes(sent, { paidAmountKrw: -1, paidAt: '2026-02-30', memo: 'x'.repeat(4001) }, AT)).toEqual({
      ok: false,
      errors: ['memo_too_long', 'invalid_amount', 'invalid_date'],
    });
    expect(updateClaimNotes(sent, { paidAmountKrw: null, paidAt: null }, AT).ok).toBe(true);
  });

  it('금액 입력 읽기', () => {
    expect(parseClaimAmount('1,250,000원')).toBe(1_250_000);
    expect(parseClaimAmount('125만')).toBe(1_250_000);
    expect(parseClaimAmount('12만5000')).toBe(125_000);
    expect(parseClaimAmount('')).toBeNull();
    expect(parseClaimAmount('12.5만')).toBeNull();
  });

  it('soft 삭제: 전송 중 금지', () => {
    expect(softDeleteClaim(claim({ status: 'sending' }), AT)).toEqual({ ok: false, error: 'sending' });
    const r = softDeleteClaim(claim({ status: 'sent' }), AT);
    expect(r.ok && r.claim.deletedAt).toBe(AT);
    expect(softDeleteClaim(claim({ deletedAt: AT }), AT)).toEqual({ ok: false, error: 'already_deleted' });
  });
});

describe('재청구(A03)', () => {
  const original = claim({
    status: 'sent',
    memo: '1차 청구',
    paidAmountKrw: 100_000,
    paidAt: '2026-11-10',
    submittedAt: '2026-11-05T10:00',
    completedAt: '2026-11-05T10:05',
    targets: [
      { seq: 1, insurerId: 10, insurerName: '삼성화재', status: 'delivered' },
      { seq: 2, insurerId: 20, insurerName: '한화생명', status: 'delivered' },
    ],
  });

  it('복제: 값·대상 유지, 상태·메모·지급액 비움, 원본 불변', () => {
    const r = prepareReclaim(original, { newId: 'new1', claimNo: 900, actorUserId: 'a1', at: AT });
    if (!r.ok) throw new Error(r.error);
    expect(r.claim).toMatchObject({
      id: 'new1',
      claimNo: 900,
      status: 'draft',
      source: 'reclaim',
      reclaimOfId: original.id,
      ownerUserId: 'p1',
      createdByUserId: 'a1',
      memo: '',
      paidAmountKrw: null,
      submittedAt: null,
      completedAt: null,
      version: 1,
      values: { claim_item: '실비-통원' },
    });
    expect(r.claim.targets.map((t) => [t.insurerName, t.status])).toEqual([
      ['삼성화재', 'pending'],
      ['한화생명', 'pending'],
    ]);
    expect(r.claim.values).not.toBe(original.values);
    expect(original.targets[0]!.status).toBe('delivered');
  });

  it('작성 중·실패·삭제 건은 재청구 불가', () => {
    expect(prepareReclaim(claim({ status: 'draft' }), { newId: 'x', claimNo: 1, actorUserId: 'p1', at: AT })).toEqual({
      ok: false,
      error: 'not_reclaimable',
    });
    expect(prepareReclaim(claim({ status: 'failed' }), { newId: 'x', claimNo: 1, actorUserId: 'p1', at: AT }).ok).toBe(
      false,
    );
    expect(
      prepareReclaim(claim({ status: 'sent', deletedAt: AT }), { newId: 'x', claimNo: 1, actorUserId: 'p1', at: AT }),
    ).toEqual({ ok: false, error: 'deleted' });
    expect(
      prepareReclaim(claim({ status: 'partially_failed' }), { newId: 'x', claimNo: 1, actorUserId: 'p1', at: AT }).ok,
    ).toBe(true);
  });

  it('재청구 사슬: 어느 건에서 찾아도 원본부터 순서대로', () => {
    const a = claim({ id: 'A', status: 'sent', createdAt: '2026-10-01T10:00' });
    const b = claim({ id: 'B', status: 'sent', reclaimOfId: 'A', createdAt: '2026-10-10T10:00' });
    const c = claim({ id: 'C', reclaimOfId: 'B', createdAt: '2026-10-20T10:00' });
    const other = claim({ id: 'Z' });
    expect(reclaimChain([c, other, b, a], 'C').map((x) => x.id)).toEqual(['A', 'B', 'C']);
    expect(reclaimChain([c, other, b, a], 'A').map((x) => x.id)).toEqual(['A', 'B', 'C']);
    expect(reclaimChain([c, other, b, a], 'Z').map((x) => x.id)).toEqual(['Z']);
    expect(reclaimChain([a], 'nope')).toEqual([]);
  });
});

describe('엑셀(A05)', () => {
  it('이름 가림', () => {
    expect(maskClaimName('홍길동')).toBe('홍*동');
    expect(maskClaimName('남궁민수')).toBe('남**수');
    expect(maskClaimName('김철')).toBe('김*');
    expect(maskClaimName('A')).toBe('*');
  });

  const rows = () =>
    claimExportRows([
      claim({
        claimNo: 101,
        status: 'sent',
        insuredName: '홍길동',
        memo: '=HYPERLINK("x")',
        paidAmountKrw: 50_000,
        completedAt: '2026-11-05T10:05',
        targets: [
          { seq: 2, insurerId: 20, insurerName: '한화생명', status: 'delivered' },
          { seq: 1, insurerId: 10, insurerName: '삼성화재', status: 'delivered' },
        ],
      }),
      claim({ deletedAt: AT }),
    ]);

  it('기본 마스킹: 이름 가림, 메모 열 없음, 삭제 제외, 보험사 순서', () => {
    const r = rows();
    expect(r).toHaveLength(2);
    expect(r[0]).not.toContain('메모');
    expect(r[1]!.slice(0, 7)).toEqual([
      101,
      '청구 완료',
      '손해보험',
      '홍*동',
      '질병',
      '2026-11-01',
      '삼성화재, 한화생명',
    ]);
    expect(r[1]![10]).toBe(50_000);
  });

  it('마스킹 해제 시 이름·메모 포함, CSV 는 BOM·CRLF·수식 주입 방지', () => {
    const r = claimExportRows([claim({ insuredName: '홍길동', memo: '=HYPERLINK("x")' })], { masked: false });
    expect(r[0]!.at(-1)).toBe('메모');
    const csv = claimRowsToCsv(r);
    expect(csv.startsWith(`${String.fromCharCode(0xfeff)}청구번호,`)).toBe(true);
    expect(csv).toContain('\r\n');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain(',홍길동,');
  });
});

describe('권한·일괄 전송(A08)', () => {
  const v = (p: Partial<ClaimViewer>): ClaimViewer => ({ tenantId: T1, userId: 'p1', role: 'planner', ...p });
  const own = claim({ ownerUserId: 'p1' });
  const other = claim({ ownerUserId: 'p2' });

  it('열람·수정·전송·삭제', () => {
    const asst = v({ userId: 'a1', role: 'assistant', assignedPlannerIds: ['p1'] });
    const boss = v({ userId: 'boss', role: 'owner' });
    expect([
      canViewClaim(asst, own),
      canEditClaim(asst, own),
      canSendClaim(asst, own),
      canDeleteClaim(asst, own),
    ]).toEqual([true, true, false, false]);
    expect([
      canViewClaim(boss, other),
      canEditClaim(boss, other),
      canSendClaim(boss, other),
      canDeleteClaim(boss, other),
    ]).toEqual([true, false, false, true]);
    expect([canViewClaim(v({}), other), canSendClaim(v({}), own)]).toEqual([false, true]);
    expect(canViewClaim(v({ tenantId: 'x', role: 'owner' }), own)).toBe(false);
    expect(filterVisibleClaims(v({}), [own, other])).toEqual([own]);
  });

  it('보낼 것·다시 보낼 것·못 보내는 이유, 대상 수', () => {
    const ready = claim({
      status: 'document_ready',
      targets: [
        { seq: 1, insurerId: 1, insurerName: 'A', status: 'document_ready' },
        { seq: 2, insurerId: 2, insurerName: 'B', status: 'document_ready' },
      ],
    });
    const partial = claim({
      status: 'partially_failed',
      targets: [
        { seq: 1, insurerId: 1, insurerName: 'A', status: 'delivered' },
        { seq: 2, insurerId: 2, insurerName: 'B', status: 'failed' },
      ],
    });
    const draft = claim({ status: 'draft' });
    const others = claim({ status: 'document_ready', ownerUserId: 'p2' });
    const emptyReady = claim({
      status: 'document_ready',
      targets: [{ seq: 1, insurerId: 1, insurerName: 'A', status: 'canceled' }],
    });
    const plan = planBulkSend(v({}), [
      ready,
      partial,
      draft,
      others,
      emptyReady,
      claim({ status: 'document_ready', deletedAt: AT }),
    ]);
    expect(plan.send).toEqual([ready]);
    expect(plan.retry).toEqual([partial]);
    expect(plan.targetCount).toBe(3);
    expect(plan.skipped.map((s) => s.reason)).toEqual(['not_ready', 'no_permission', 'no_target', 'deleted']);
  });

  it('상한 넘으면 over_limit', () => {
    const list = Array.from({ length: 3 }, () => claim({ status: 'document_ready' }));
    const plan = planBulkSend(v({}), list, 2);
    expect(plan.send).toHaveLength(2);
    expect(plan.skipped.map((s) => s.reason)).toEqual(['over_limit']);
  });

  it('보조는 일괄 전송 불가', () => {
    const plan = planBulkSend(v({ userId: 'a1', role: 'assistant', assignedPlannerIds: ['p1'] }), [
      claim({ status: 'document_ready' }),
    ]);
    expect(plan.skipped.map((s) => s.reason)).toEqual(['no_permission']);
  });
});
