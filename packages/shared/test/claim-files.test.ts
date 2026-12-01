import { describe, expect, it } from 'vitest';
import {
  CLAIM_ATTACHMENT_MAX_PAGES,
  claimAttachmentLimit,
  planClaimAttachmentAdd,
  removeClaimAttachment,
  reorderClaimAttachments,
  setClaimAttachmentImageMode,
  summarizeClaimAttachments,
  type ClaimAttachment,
} from '../src/claim-files/attachments.js';
import type { PartyRequirement } from '../src/templates/engine.js';
import { checkClaimSignatures, validateClaimSignature, type ClaimSignature } from '../src/claim-files/signatures.js';
import { checkClaimSignatures as rootCheck } from '../src/index.js';

const NOW = '2026-11-18T10:00';
let seq = 0;
function att(over: Partial<ClaimAttachment> = {}): ClaimAttachment {
  seq += 1;
  return {
    id: `a${seq}`,
    claimId: 'C1',
    fileId: `f${seq}`,
    kind: 'document',
    pageOrder: seq,
    imageMode: 'original',
    pageCount: 1,
    uploadedBy: 'planner',
    createdAt: NOW,
    deletedAt: null,
    ...over,
  };
}
const rows = (n: number, pages = 1) => {
  seq = 0;
  return Array.from({ length: n }, () => att({ pageCount: pages }));
};
const reason = (r: { ok: boolean; reason?: string }) => (r.ok ? 'ok' : r.reason);
const newItem = (pageCount = 1) => ({ fileId: 'nf', kind: 'document' as const, imageMode: 'scan' as const, pageCount, uploadedBy: 'customer' as const });

describe('claimAttachmentLimit', () => {
  it('템플릿 한도와 50 중 작은 값, 없으면 50', () => {
    expect(CLAIM_ATTACHMENT_MAX_PAGES).toBe(50);
    expect(claimAttachmentLimit()).toBe(50);
    expect(claimAttachmentLimit(30)).toBe(30);
    expect(claimAttachmentLimit(80)).toBe(50);
    expect(claimAttachmentLimit(0)).toBe(50);
  });
});

describe('summarizeClaimAttachments', () => {
  it('삭제 안 된 행만 합계·순서', () => {
    const rs = rows(3, 2);
    rs[1] = { ...rs[1]!, deletedAt: NOW };
    const s = summarizeClaimAttachments(rs);
    expect(s.totalPages).toBe(4);
    expect(s.remaining).toBe(46);
    expect(s.items.map((i) => i.id)).toEqual(['a1', 'a3']);
    expect(s.issues).toEqual([]);
  });
  it('순서는 page_order 오름차순', () => {
    seq = 0;
    const s = summarizeClaimAttachments([att({ pageOrder: 3 }), att({ pageOrder: 1 })]);
    expect(s.items.map((i) => i.pageOrder)).toEqual([1, 3]);
  });
  it('행 이상: 장수 0·소수, 순서 중복, 모르는 종류, 한도 초과', () => {
    seq = 0;
    const s = summarizeClaimAttachments([
      att({ pageCount: 0 }),
      att({ pageCount: 1.5 }),
      att({ pageOrder: 2 }),
      att({ kind: 'photo' as never }),
      att({ pageCount: 60 }),
    ]);
    const codes = s.issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['bad_page_count', 'duplicate_order', 'bad_kind', 'over_limit']));
  });
});

describe('planClaimAttachmentAdd', () => {
  it('끝에 이어 붙이고 순서 번호를 매김', () => {
    const r = planClaimAttachmentAdd(rows(2), [newItem(3), newItem(1)], { claimId: 'C1', now: NOW, ids: ['n1', 'n2'] });
    if (!r.ok) throw new Error(r.reason);
    expect(r.added.map((a) => [a.id, a.pageOrder, a.pageCount, a.claimId, a.createdAt])).toEqual([
      ['n1', 3, 3, 'C1', NOW],
      ['n2', 4, 1, 'C1', NOW],
    ]);
  });
  it('정확히 한도면 허용, 넘으면 전부 거부하고 들어갈 수 있는 장수 안내', () => {
    expect(reason(planClaimAttachmentAdd(rows(48), [newItem(2)], { claimId: 'C1', now: NOW, ids: ['n'] }))).toBe('ok');
    const r = planClaimAttachmentAdd(rows(48), [newItem(1), newItem(2)], { claimId: 'C1', now: NOW, ids: ['x', 'y'] });
    expect(r).toMatchObject({ ok: false, reason: 'over_limit', fits: 2 });
  });
  it('템플릿 한도 적용', () => {
    expect(reason(planClaimAttachmentAdd(rows(10), [newItem(1)], { claimId: 'C1', now: NOW, ids: ['n'], maxPages: 10 }))).toBe(
      'over_limit',
    );
  });
  it('삭제된 행은 한도 계산에서 빠짐', () => {
    const rs = rows(50);
    rs[0] = { ...rs[0]!, deletedAt: NOW };
    expect(reason(planClaimAttachmentAdd(rs, [newItem(1)], { claimId: 'C1', now: NOW, ids: ['n'] }))).toBe('ok');
  });
  it('입력 오류: 빈 목록·장수 불량·종류 불량·ID 개수 불일치·now 불량', () => {
    const o = { claimId: 'C1', now: NOW, ids: ['n'] };
    expect(reason(planClaimAttachmentAdd([], [], { ...o, ids: [] }))).toBe('empty');
    expect(reason(planClaimAttachmentAdd([], [newItem(0)], o))).toBe('bad_page_count');
    expect(reason(planClaimAttachmentAdd([], [{ ...newItem(1), imageMode: 'color' as never }], o))).toBe('bad_kind');
    expect(reason(planClaimAttachmentAdd([], [newItem(1)], { ...o, ids: [] }))).toBe('bad_ids');
    expect(() => planClaimAttachmentAdd([], [newItem(1)], { ...o, now: 'x' })).toThrow(RangeError);
  });
});

describe('순서·삭제·원본/스캔', () => {
  it('순서 바꾸기: 남은 행 전부의 순열이면 1..n', () => {
    const r = reorderClaimAttachments(rows(3), ['a3', 'a1', 'a2']);
    if (!r.ok) throw new Error(r.reason);
    expect(r.rows.filter((x) => !x.deletedAt).map((x) => [x.id, x.pageOrder])).toEqual([
      ['a3', 1],
      ['a1', 2],
      ['a2', 3],
    ]);
  });
  it('순서 바꾸기: 빠짐·중복·모르는 ID·삭제된 ID는 거부', () => {
    const rs = rows(3);
    expect(reason(reorderClaimAttachments(rs, ['a1', 'a2']))).toBe('bad_order');
    expect(reason(reorderClaimAttachments(rs, ['a1', 'a1', 'a2']))).toBe('bad_order');
    expect(reason(reorderClaimAttachments(rs, ['a1', 'a2', 'zz']))).toBe('bad_order');
    rs[2] = { ...rs[2]!, deletedAt: NOW };
    expect(reason(reorderClaimAttachments(rs, ['a1', 'a2', 'a3']))).toBe('bad_order');
  });
  it('삭제: soft delete 후 남은 행 1..n 재번호', () => {
    const r = removeClaimAttachment(rows(3), 'a2', NOW);
    if (!r.ok) throw new Error(r.reason);
    expect(r.rows.find((x) => x.id === 'a2')!.deletedAt).toBe(NOW);
    expect(r.rows.filter((x) => !x.deletedAt).map((x) => [x.id, x.pageOrder])).toEqual([
      ['a1', 1],
      ['a3', 2],
    ]);
    expect(reason(removeClaimAttachment(r.rows, 'a2', NOW))).toBe('not_found');
  });
  it('원본/스캔 전환, 모르는 값 거부', () => {
    const r = setClaimAttachmentImageMode(rows(1), 'a1', 'scan');
    expect(r.ok && r.rows[0]!.imageMode).toBe('scan');
    expect(reason(setClaimAttachmentImageMode(rows(1), 'a1', 'gray' as never))).toBe('bad_kind');
    expect(reason(setClaimAttachmentImageMode(rows(1), 'zz', 'scan'))).toBe('not_found');
  });
});


const PREVIEW = 'a'.repeat(64);
function sig(over: Partial<ClaimSignature> = {}): ClaimSignature {
  return {
    id: 's1',
    claimId: 'C1',
    partyRole: 'insured',
    signerName: '김민준',
    method: 'in_person',
    signatureRequestId: null,
    imageFileId: 'img1',
    previewSha256: PREVIEW,
    commitmentSha256: null,
    consentDocumentIds: [],
    ip: null,
    userAgent: null,
    signedAt: NOW,
    createdAt: NOW,
    ...over,
  };
}
const party = (role: PartyRequirement['role'], over: Partial<PartyRequirement> = {}): PartyRequirement => ({
  role,
  label: role,
  required: true,
  signature: true,
  same_as: [],
  ...over,
});
const codesOf = (s: ClaimSignature) => validateClaimSignature(s).map((i) => i.code);

describe('validateClaimSignature', () => {
  it('정상 대면 서명은 이슈 없음', () => {
    expect(validateClaimSignature(sig())).toEqual([]);
  });
  it('비대면은 서명 요청 ID·commitment 필요, 대면은 서명 요청 ID 없어야', () => {
    expect(codesOf(sig({ method: 'untact' }))).toEqual(['missing_request', 'missing_commitment']);
    expect(codesOf(sig({ method: 'untact', signatureRequestId: 'r1', commitmentSha256: 'b'.repeat(64) }))).toEqual([]);
    expect(codesOf(sig({ signatureRequestId: 'r1' }))).toEqual(['unexpected_request']);
  });
  it('해시 형식·이름·시각·방법·이미지', () => {
    expect(codesOf(sig({ previewSha256: 'xyz' }))).toContain('bad_hash');
    expect(codesOf(sig({ method: 'untact', signatureRequestId: 'r', commitmentSha256: 'A'.repeat(63) }))).toContain('bad_hash');
    expect(codesOf(sig({ signerName: '  ' }))).toContain('missing_name');
    expect(codesOf(sig({ signedAt: 'x' }))).toContain('bad_date');
    expect(codesOf(sig({ method: 'fax' as never }))).toContain('bad_method');
    expect(codesOf(sig({ imageFileId: '' }))).toContain('missing_image');
  });
});

describe('checkClaimSignatures', () => {
  const base = { claimId: 'C1', currentPreviewSha256: PREVIEW };
  it('필수 서명 대상이 모두 서명하면 완료', () => {
    const r = checkClaimSignatures({ ...base, parties: [party('insured'), party('contractor')], signatures: [sig(), sig({ id: 's2', partyRole: 'contractor' })] });
    expect(r.ready).toBe(true);
    expect(r.missing).toEqual([]);
  });
  it('필수 서명 누락, 서명 대상 아님·필수 아님은 요구 안 함', () => {
    const r = checkClaimSignatures({
      ...base,
      parties: [party('insured'), party('contractor'), party('beneficiary', { signature: false }), party('claimant', { required: false })],
      signatures: [sig()],
    });
    expect(r.ready).toBe(false);
    expect(r.missing).toEqual(['contractor']);
  });
  it('"○○와 동일" 토글: 템플릿 same_as에 있으면 다른 역할 서명으로 충족, 없으면 무효 토글', () => {
    const parties = [party('insured'), party('contractor', { same_as: ['insured'] })];
    expect(checkClaimSignatures({ ...base, parties, signatures: [sig()], sameAs: { contractor: 'insured' } }).ready).toBe(true);
    const bad = checkClaimSignatures({ ...base, parties: [party('insured'), party('contractor')], signatures: [sig()], sameAs: { contractor: 'insured' } });
    expect(bad.ready).toBe(false);
    expect(bad.issues.map((i) => i.code)).toContain('bad_same_as');
  });
  it('서명 뒤 문서가 바뀌면(미리보기 해시 불일치) stale, 대소문자는 무시', () => {
    const r = checkClaimSignatures({ ...base, currentPreviewSha256: 'c'.repeat(64), parties: [party('insured')], signatures: [sig()] });
    expect(r.ready).toBe(false);
    expect(r.stale).toEqual(['insured']);
    expect(checkClaimSignatures({ ...base, currentPreviewSha256: PREVIEW.toUpperCase(), parties: [party('insured')], signatures: [sig()] }).ready).toBe(true);
  });
  it('다른 청구 서명·같은 역할 중복·템플릿에 없는 역할·형식 오류 서명은 이슈, 완료 아님', () => {
    const p = [party('insured')];
    expect(checkClaimSignatures({ ...base, parties: p, signatures: [sig({ claimId: 'C9' })] }).ready).toBe(false);
    const dup = checkClaimSignatures({ ...base, parties: p, signatures: [sig(), sig({ id: 's2' })] });
    expect(dup.ready).toBe(false);
    expect(dup.issues.map((i) => i.code)).toContain('duplicate_role');
    const extra = checkClaimSignatures({ ...base, parties: p, signatures: [sig(), sig({ id: 's3', partyRole: 'vet' })] });
    expect(extra.issues.map((i) => i.code)).toContain('unexpected_role');
    expect(checkClaimSignatures({ ...base, parties: p, signatures: [sig({ signerName: '' })] }).ready).toBe(false);
  });
  it('서명 대상이 하나도 없으면 완료가 아님(no_signers), 루트 export', () => {
    expect(rootCheck({ ...base, parties: [party('insured', { signature: false })], signatures: [] })).toMatchObject({
      ready: false,
      issues: [{ code: 'no_signers' }],
    });
  });
});

describe('리뷰 반영', () => {
  it('장수·순서가 깨진 행이 있으면 추가 거부(bad_rows), 요약의 남은 장수는 0', () => {
    for (const bad of [{ pageCount: 0 }, { pageCount: Number.NaN }, { pageCount: 0.5 }, { pageCount: -10 }, { pageCount: '3' as never }, { pageOrder: Number.NaN }]) {
      const rs = [...rows(1, 49), att({ ...bad })];
      expect(reason(planClaimAttachmentAdd(rs, [newItem(1)], { claimId: 'C1', now: NOW, ids: ['n'] })), JSON.stringify(bad)).toBe('bad_rows');
    }
    const s = summarizeClaimAttachments([...rows(1, 10), att({ pageCount: 0 })]);
    expect(s.remaining).toBe(0);
    seq = 0;
    expect(summarizeClaimAttachments([att({ pageOrder: 1.5 })]).issues.map((i) => i.code)).toContain('bad_order');
  });
  it('새 ID가 기존 행과 겹치면 bad_ids', () => {
    expect(reason(planClaimAttachmentAdd(rows(1), [newItem(1)], { claimId: 'C1', now: NOW, ids: ['a1'] }))).toBe('bad_ids');
  });
  it('동일 연쇄(청구인=수익자=피보험자)는 각 단계가 템플릿에서 허용되면 충족', () => {
    const parties = [party('insured'), party('beneficiary', { same_as: ['insured'] }), party('claimant', { same_as: ['insured', 'beneficiary'] })];
    const r = checkClaimSignatures({ claimId: 'C1', currentPreviewSha256: PREVIEW, parties, signatures: [sig()], sameAs: { beneficiary: 'insured', claimant: 'beneficiary' } });
    expect(r.ready).toBe(true);
  });
  it('동일 연쇄에 순환이 있거나 중간 단계가 허용되지 않으면 bad_same_as', () => {
    const parties = [party('insured'), party('beneficiary', { same_as: ['claimant'] }), party('claimant', { same_as: ['beneficiary'] })];
    const r = checkClaimSignatures({ claimId: 'C1', currentPreviewSha256: PREVIEW, parties, signatures: [sig()], sameAs: { beneficiary: 'claimant', claimant: 'beneficiary' } });
    expect(r.ready).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain('bad_same_as');
    const p2 = [party('insured'), party('beneficiary', { same_as: [] }), party('claimant', { same_as: ['beneficiary'] })];
    const r2 = checkClaimSignatures({ claimId: 'C1', currentPreviewSha256: PREVIEW, parties: p2, signatures: [sig()], sameAs: { beneficiary: 'insured', claimant: 'beneficiary' } });
    expect(r2.ready).toBe(false);
    expect(r2.issues.map((i) => i.code)).toContain('bad_same_as');
  });
});
