import { describe, expect, it } from 'vitest';
import type { ConsentDocument, ConsentRecord } from '../src/consents/types.js';
import { validateConsentRecord } from '../src/consents/validate.js';
import { currentConsentDocument, resolveConsentStatus } from '../src/consents/status.js';
import { checkClaimConsents, listExpiringConsents } from '../src/index.js';

const DOCS: ConsentDocument[] = [
  { id: 'd-cu-1', consentType: 'collect_use', version: '1', effectiveAt: '2026-01-01T00:00', retiredAt: '2026-06-01T00:00' },
  { id: 'd-cu-2', consentType: 'collect_use', version: '2', effectiveAt: '2026-06-01T00:00' },
  { id: 'd-ui-1', consentType: 'unique_id', version: '1', effectiveAt: '2026-01-01T00:00' },
  { id: 'd-se-1', consentType: 'sensitive', version: '1', effectiveAt: '2026-01-01T00:00' },
  { id: 'd-tp-1', consentType: 'third_party', version: '1', effectiveAt: '2026-01-01T00:00' },
  { id: 'd-cd-1', consentType: 'claim_delegation', version: '1', effectiveAt: '2026-01-01T00:00' },
  { id: 'd-pt-1', consentType: 'planner_terms', version: '1', effectiveAt: '2026-01-01T00:00' },
];

let seq = 0;
function rec(over: Partial<ConsentRecord> = {}): ConsentRecord {
  seq += 1;
  return {
    id: `r${seq}`,
    customerId: 'c1',
    consentDocumentId: 'd-cu-2',
    granted: true,
    method: 'in_person_signature',
    signatureId: 's1',
    evidenceFileId: null,
    collectedByUserId: 'u1',
    grantedAt: '2026-07-01T10:00',
    expiresAt: null,
    revokedAt: null,
    createdAt: '2026-07-01T10:00',
    ...over,
  };
}
const codes = (r: ConsentRecord) => validateConsentRecord(r, DOCS).map((i) => i.code);

describe('validateConsentRecord', () => {
  it('정상 대면 서명 기록은 이슈 없음', () => {
    expect(validateConsentRecord(rec(), DOCS)).toEqual([]);
  });
  it('서명 방식인데 서명 ID가 없으면 missing_signature', () => {
    expect(codes(rec({ signatureId: null }))).toContain('missing_signature');
    expect(codes(rec({ method: 'untact_link', signatureId: undefined }))).toContain('missing_signature');
  });

  it('미청구 조회 링크에서 받은 동의는 링크가 근거라 서명이 없어도 된다(링크 방식일 때만)', () => {
    expect(codes(rec({ method: 'untact_link', signatureId: null, unclaimedRequestId: 'l1' }))).toEqual([]);
    expect(codes(rec({ method: 'in_person_signature', signatureId: null, unclaimedRequestId: 'l1' }))).toContain(
      'missing_signature',
    );
  });
  it('종이 업로드인데 증빙 파일이 없으면 missing_evidence', () => {
    expect(codes(rec({ method: 'paper_upload', signatureId: null }))).toEqual(['missing_evidence']);
    expect(codes(rec({ method: 'paper_upload', signatureId: null, evidenceFileId: 'f1' }))).toEqual([]);
  });
  it('날짜 순서 오류', () => {
    expect(codes(rec({ expiresAt: '2026-06-30T00:00' }))).toContain('expires_before_granted');
    expect(codes(rec({ revokedAt: '2026-06-30T00:00' }))).toContain('revoked_before_granted');
  });
  it('문서 목록에 없는 ID는 unknown_document', () => {
    expect(codes(rec({ consentDocumentId: 'nope' }))).toEqual(['unknown_document']);
  });
  it('문서 유효 기간 밖에서 받은 동의는 outside_document_period', () => {
    expect(codes(rec({ grantedAt: '2026-05-01T00:00' }))).toContain('outside_document_period');
    expect(codes(rec({ consentDocumentId: 'd-cu-1', grantedAt: '2026-06-01T00:00' }))).toContain(
      'outside_document_period',
    );
    expect(codes(rec({ consentDocumentId: 'd-cu-1', grantedAt: '2026-05-31T23:59' }))).toEqual([]);
  });
  it('모든 이슈에 한국어 문구가 있음', () => {
    for (const i of validateConsentRecord(rec({ signatureId: null, consentDocumentId: 'nope' }), DOCS)) {
      expect(i.message.length).toBeGreaterThan(0);
    }
  });
});



const NOW = '2026-11-17T12:00';
const st = (records: ConsentRecord[], type: Parameters<typeof resolveConsentStatus>[1] = 'collect_use', opts = {}) =>
  resolveConsentStatus('c1', type, records, DOCS, NOW, opts);

describe('resolveConsentStatus', () => {
  it('기록이 없으면 missing', () => {
    expect(st([]).state).toBe('missing');
  });
  it('정상 기록이면 valid, 현재 버전이면 outdated 아님', () => {
    const s = st([rec()]);
    expect(s.state).toBe('valid');
    expect(s.outdated).toBe(false);
    expect(s.document?.id).toBe('d-cu-2');
  });
  it('최신 기록이 거부면 이전 동의가 있어도 refused', () => {
    expect(st([rec(), rec({ granted: false, grantedAt: '2026-08-01T00:00', createdAt: '2026-08-01T00:00' })]).state).toBe(
      'refused',
    );
  });
  it('grantedAt 동률이면 createdAt이 늦은 기록이 최신', () => {
    const a = rec({ granted: false, createdAt: '2026-07-01T10:00' });
    const b = rec({ createdAt: '2026-07-01T10:05' });
    expect(st([b, a]).state).toBe('valid');
  });
  it('철회 시각이 지났으면 revoked, 미래면 아직 valid', () => {
    expect(st([rec({ revokedAt: '2026-11-01T00:00' })]).state).toBe('revoked');
    expect(st([rec({ revokedAt: '2026-12-01T00:00' })]).state).toBe('valid');
    expect(st([rec({ revokedAt: NOW })]).state).toBe('revoked');
  });
  it('만료 시각이 지금과 같으면 expired', () => {
    expect(st([rec({ expiresAt: NOW })]).state).toBe('expired');
    expect(st([rec({ expiresAt: '2026-11-17T12:01' })]).state).toBe('valid');
  });
  it('다른 고객 기록은 영향 없음', () => {
    expect(st([rec({ customerId: 'c2' })]).state).toBe('missing');
    expect(st([rec(), rec({ customerId: 'c2', granted: false, grantedAt: '2026-09-01T00:00' })]).state).toBe('valid');
  });
  it('다른 종류 문서 기록은 영향 없음', () => {
    expect(st([rec({ consentDocumentId: 'd-ui-1' })]).state).toBe('missing');
  });
  it('구버전 동의는 valid + outdated, requireCurrentVersion이면 invalid', () => {
    const old = rec({ consentDocumentId: 'd-cu-1', grantedAt: '2026-03-01T00:00', createdAt: '2026-03-01T00:00' });
    const s = st([old]);
    expect(s.state).toBe('valid');
    expect(s.outdated).toBe(true);
    const strict = st([old], 'collect_use', { requireCurrentVersion: true });
    expect(strict.state).toBe('invalid');
    expect(strict.issues.map((i) => i.code)).toContain('outdated_version');
  });
  it('지금 버전이 재동의를 요구하는 개정이면 구버전 동의는 invalid(outdated_version), 지금 버전 동의는 valid', () => {
    const docs = DOCS.map((d) => (d.id === 'd-cu-2' ? { ...d, requiresReconsent: true } : d));
    const old = rec({ consentDocumentId: 'd-cu-1', grantedAt: '2026-03-01T00:00', createdAt: '2026-03-01T00:00' });
    const s = resolveConsentStatus('c1', 'collect_use', [old], docs, NOW);
    expect(s.state).toBe('invalid');
    expect(s.issues.map((i) => i.code)).toEqual(['outdated_version']);
    expect(resolveConsentStatus('c1', 'collect_use', [rec()], docs, NOW).state).toBe('valid');
  });
  it('재동의 기준은 받은 문서 뒤의 마지막 재동의 개정: v2(재동의)·v3(불요)면 v1 동의는 무효, v2 동의는 유효', () => {
    const docs: ConsentDocument[] = [
      ...DOCS.filter((d) => d.consentType !== 'collect_use'),
      { id: 'cu1', consentType: 'collect_use', version: '1', effectiveAt: '2026-01-01T00:00' },
      { id: 'cu2', consentType: 'collect_use', version: '2', effectiveAt: '2026-03-01T00:00', requiresReconsent: true },
      { id: 'cu3', consentType: 'collect_use', version: '3', effectiveAt: '2026-05-01T00:00' },
    ];
    const at = { grantedAt: '2026-02-01T00:00', createdAt: '2026-02-01T00:00' };
    const v1 = resolveConsentStatus('c1', 'collect_use', [rec({ consentDocumentId: 'cu1', ...at })], docs, NOW);
    expect(v1.state).toBe('invalid');
    expect(v1.issues.map((i) => i.code)).toEqual(['outdated_version']);
    const v2 = rec({ consentDocumentId: 'cu2', grantedAt: '2026-04-01T00:00', createdAt: '2026-04-01T00:00' });
    expect(resolveConsentStatus('c1', 'collect_use', [v2], docs, NOW).state).toBe('valid');
  });
  it('증빙 없는 기록은 invalid', () => {
    const s = st([rec({ signatureId: null })]);
    expect(s.state).toBe('invalid');
    expect(s.issues.map((i) => i.code)).toEqual(['missing_signature']);
  });
});

describe('currentConsentDocument', () => {
  it('지금 유효한 가장 늦은 버전', () => {
    expect(currentConsentDocument('collect_use', DOCS, NOW)?.id).toBe('d-cu-2');
    expect(currentConsentDocument('collect_use', DOCS, '2026-03-01T00:00')?.id).toBe('d-cu-1');
    expect(currentConsentDocument('privacy_policy', DOCS, NOW)).toBeUndefined();
  });
});

const FULL_DOCS: Record<string, string> = {
  collect_use: 'd-cu-2',
  unique_id: 'd-ui-1',
  sensitive: 'd-se-1',
  third_party: 'd-tp-1',
  claim_delegation: 'd-cd-1',
};
const fullSet = (customerId: string, skip: string[] = []) =>
  Object.entries(FULL_DOCS)
    .filter(([type]) => !skip.includes(type))
    .map(([, docId]) => rec({ customerId, consentDocumentId: docId }));

describe('checkClaimConsents', () => {
  const check = (subjectIds: string[], records: ConsentRecord[]) =>
    checkClaimConsents({ subjectIds, records, documents: DOCS, now: NOW });

  it('5종 모두 유효하면 청구 가능', () => {
    const r = check(['c1'], fullSet('c1'));
    expect(r.ready).toBe(true);
    expect(r.subjects[0]).toMatchObject({ customerId: 'c1', ready: true, missing: [] });
    expect(r.subjects[0]!.statuses).toHaveLength(5);
  });
  it('1종 빠지면 그 종류가 missing에 나오고 불가', () => {
    const r = check(['c1'], fullSet('c1', ['claim_delegation']));
    expect(r.ready).toBe(false);
    expect(r.subjects[0]!.missing).toEqual(['claim_delegation']);
  });
  it('당사자 2명 중 1명만 부족해도 전체 불가', () => {
    const r = check(['c1', 'c2'], [...fullSet('c1'), ...fullSet('c2', ['sensitive'])]);
    expect(r.ready).toBe(false);
    expect(r.subjects.map((s) => s.ready)).toEqual([true, false]);
  });
  it('당사자가 없으면 불가(no_subjects)', () => {
    const r = check([], []);
    expect(r.ready).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(['no_subjects']);
  });
  it('중복 당사자는 한 번만 점검', () => {
    expect(check(['c1', 'c1'], fullSet('c1')).subjects).toHaveLength(1);
  });
  it('모르는 문서를 가리키는 기록이 있으면 그 당사자는 불가', () => {
    const r = check(['c1'], [...fullSet('c1'), rec({ consentDocumentId: 'ghost' })]);
    expect(r.ready).toBe(false);
    expect(r.subjects[0]!.ready).toBe(false);
    expect(r.issues.map((i) => i.code)).toContain('unknown_document');
  });
  it('설계사용 동의는 점검하지 않음', () => {
    const r = check(['c1'], fullSet('c1'));
    expect(r.subjects[0]!.statuses.map((s) => s.consentType)).not.toContain('planner_terms');
  });
});

describe('listExpiringConsents', () => {
  it('기준 일수 안에 만료되는 유효 동의만, 만료 순 정렬', () => {
    const records = [
      rec({ customerId: 'c1', consentDocumentId: 'd-ui-1', expiresAt: '2026-12-10T12:00' }),
      rec({ customerId: 'c2', consentDocumentId: 'd-ui-1', expiresAt: '2026-11-20T00:00' }),
      rec({ customerId: 'c3', consentDocumentId: 'd-ui-1', expiresAt: '2027-02-01T00:00' }),
      rec({ customerId: 'c4', consentDocumentId: 'd-ui-1', expiresAt: '2026-11-01T00:00' }),
      rec({ customerId: 'c5', consentDocumentId: 'd-ui-1', expiresAt: '2026-11-25T00:00', revokedAt: '2026-11-10T00:00' }),
    ];
    const list = listExpiringConsents({ records, documents: DOCS, now: NOW, withinDays: 30 });
    expect(list).toEqual([
      { customerId: 'c2', consentType: 'unique_id', expiresAt: '2026-11-20T00:00', daysLeft: 3 },
      { customerId: 'c1', consentType: 'unique_id', expiresAt: '2026-12-10T12:00', daysLeft: 23 },
    ]);
  });
});

describe('날짜 해석·오류는 막는 쪽', () => {
  const five = (over: Partial<ConsentRecord> = {}) => fullSet('c1').map((r) => ({ ...r, ...over }));
  const ready = (records: ConsentRecord[], now = NOW, documents = DOCS) =>
    checkClaimConsents({ subjectIds: ['c1'], records, documents, now });

  it('읽을 수 없는 revokedAt은 invalid_date, 청구 불가', () => {
    const recs = fullSet('c1');
    recs[2] = { ...recs[2]!, revokedAt: '2026/13/45' };
    const r = ready(recs);
    expect(r.ready).toBe(false);
    expect(r.subjects[0]!.statuses[2]!.issues.map((i) => i.code)).toContain('invalid_date');
  });
  it('읽을 수 없는 expiresAt·createdAt·범위 밖 날짜도 invalid_date', () => {
    expect(codes(rec({ expiresAt: 'soon' }))).toContain('invalid_date');
    expect(codes(rec({ createdAt: '' }))).toContain('invalid_date');
    expect(codes(rec({ grantedAt: '2026-02-30T10:00', createdAt: '2026-02-30T10:00' }))).toContain('invalid_date');
  });
  it('읽을 수 없는 grantedAt 기록이 있으면 더 새 기록이 있어도 invalid', () => {
    const bad = rec({ grantedAt: 'not-a-date' });
    const s = st([bad, rec({ grantedAt: '2026-08-01T00:00', createdAt: '2026-08-01T00:00' })]);
    expect(s.state).toBe('invalid');
    expect(s.issues.map((i) => i.code)).toContain('invalid_date');
  });
  it('문서 날짜를 읽을 수 없으면 그 문서를 가리키는 기록은 invalid_date', () => {
    const docs = DOCS.map((d) => (d.id === 'd-se-1' ? { ...d, effectiveAt: 'x' } : d));
    expect(ready(fullSet('c1'), NOW, docs).ready).toBe(false);
  });
  it('now를 읽을 수 없으면 청구 불가(invalid_now), 상태 함수는 RangeError', () => {
    const r = ready(five({ expiresAt: '2026-03-01T00:00' }), 'garbage');
    expect(r.ready).toBe(false);
    expect(r.issues.map((i) => i.code)).toEqual(['invalid_now']);
    expect(() => st([rec()], 'collect_use', {}) && resolveConsentStatus('c1', 'collect_use', [], DOCS, 'garbage')).toThrow(
      RangeError,
    );
    expect(() => listExpiringConsents({ records: [], documents: DOCS, now: 'garbage', withinDays: 30 })).toThrow(RangeError);
  });
  it('오프셋 없는 시각은 한국 시간: 날짜만·시각·Z 표기가 같은 순간이면 같게 판정', () => {
    // 2026-11-17 00:00 KST = 2026-11-16T15:00Z
    for (const exp of ['2026-11-17', '2026-11-17T00:00', '2026-11-16T15:00Z', '2026-11-17T00:00:00+09:00']) {
      expect(resolveConsentStatus('c1', 'collect_use', [rec({ expiresAt: exp })], DOCS, '2026-11-17T00:00').state).toBe(
        'expired',
      );
      expect(resolveConsentStatus('c1', 'collect_use', [rec({ expiresAt: exp })], DOCS, '2026-11-16T23:59').state).toBe(
        'valid',
      );
    }
  });
  it('같은 시각의 동의·거부는 입력 순서와 무관하게 거부가 이김', () => {
    const yes = rec();
    const no = rec({ granted: false });
    expect(st([yes, no]).state).toBe('refused');
    expect(st([no, yes]).state).toBe('refused');
  });
  it('만료 임박 목록도 requireCurrentVersion을 따름', () => {
    const old = rec({
      consentDocumentId: 'd-cu-1',
      grantedAt: '2026-03-01T00:00',
      createdAt: '2026-03-01T00:00',
      expiresAt: '2026-11-20T00:00',
    });
    const base = { records: [old], documents: DOCS, now: NOW, withinDays: 30 };
    expect(listExpiringConsents(base)).toHaveLength(1);
    expect(listExpiringConsents({ ...base, options: { requireCurrentVersion: true } })).toHaveLength(0);
  });
});

describe('미래 시각 동의(R03a, #17 B1)', () => {
  const NOW = '2026-08-01T00:00';
  it('grantedAt > now 기록은 유효가 아니라 invalid(granted_in_future)', () => {
    const s = resolveConsentStatus('c1', 'collect_use', [rec({ grantedAt: '2027-01-01T00:00', createdAt: '2026-07-01T10:00' })], DOCS, NOW);
    expect(s.state).toBe('invalid');
    expect(s.issues.map((i) => i.code)).toEqual(['granted_in_future']);
  });
  it('미래 시각 기록이 섞여 있으면 과거 유효 동의가 있어도 막는다(최신을 믿을 수 없음)', () => {
    const recs = [rec(), rec({ granted: false, grantedAt: '2027-01-01T00:00' })];
    const s = resolveConsentStatus('c1', 'collect_use', recs, DOCS, NOW);
    expect(s.state).toBe('invalid');
    expect(s.issues.map((i) => i.code)).toEqual(['granted_in_future']);
  });
  it('grantedAt == now 는 유효(경계)', () => {
    expect(resolveConsentStatus('c1', 'collect_use', [rec({ grantedAt: NOW })], DOCS, NOW).state).toBe('valid');
  });
  it('청구 가능 판정도 미래 시각 동의로는 통과하지 않는다', () => {
    const future = '2027-01-01T00:00';
    const recs = [
      rec({ grantedAt: future }),
      rec({ consentDocumentId: 'd-ui-1', grantedAt: future }),
      rec({ consentDocumentId: 'd-se-1', grantedAt: future }),
      rec({ consentDocumentId: 'd-tp-1', grantedAt: future }),
      rec({ consentDocumentId: 'd-cd-1', grantedAt: future }),
    ];
    const r = checkClaimConsents({ subjectIds: ['c1'], records: recs, documents: DOCS, now: NOW });
    expect(r.ready).toBe(false);
    expect(r.subjects[0]!.missing).toHaveLength(5);
  });
});
