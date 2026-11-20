// 가상 데이터. 실제 사람이 아니다.
import type { ConsentDocument, ConsentRecord, ConsentType } from '@bozone/shared';

export const NOW = '2026-11-17T12:00';

export const customers = [
  { id: 'c1', name: '김민준' },
  { id: 'c2', name: '이서연' },
  { id: 'c3', name: '박도윤' },
  { id: 'c4', name: '최하은' },
];

export const documents: ConsentDocument[] = [
  { id: 'cu-1', consentType: 'collect_use', version: '2026.01', effectiveAt: '2026-01-01T00:00', retiredAt: '2026-09-01T00:00' },
  { id: 'cu-2', consentType: 'collect_use', version: '2026.09', effectiveAt: '2026-09-01T00:00' },
  { id: 'ui-1', consentType: 'unique_id', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
  { id: 'se-1', consentType: 'sensitive', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
  { id: 'tp-1', consentType: 'third_party', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
  { id: 'cd-1', consentType: 'claim_delegation', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
  { id: 'pt-1', consentType: 'planner_terms', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
  { id: 'pp-1', consentType: 'privacy_policy', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
  { id: 'pe-1', consentType: 'processing_entrustment', version: '2026.01', effectiveAt: '2026-01-01T00:00' },
];

const docOf = (type: ConsentType, ver = 0) => documents.filter((d) => d.consentType === type).at(ver - 1)!.id;
let seq = 0;
const r = (customerId: string, type: ConsentType, over: Partial<ConsentRecord> = {}): ConsentRecord => {
  seq += 1;
  const at = over.grantedAt ?? '2026-10-02T10:00';
  return {
    id: `rec-${seq}`,
    customerId,
    consentDocumentId: docOf(type),
    granted: true,
    method: 'in_person_signature',
    signatureId: `sig-${seq}`,
    evidenceFileId: null,
    collectedByUserId: 'planner-1',
    grantedAt: at,
    expiresAt: null,
    revokedAt: null,
    createdAt: at,
    ...over,
  };
};

const FIVE: ConsentType[] = ['collect_use', 'unique_id', 'sensitive', 'third_party', 'claim_delegation'];

export const initialRecords: ConsentRecord[] = [
  // 김민준: 5종 모두 유효, 고유식별은 2주 뒤 만료
  ...FIVE.map((t) => r('c1', t, t === 'unique_id' ? { expiresAt: '2026-12-01T00:00' } : {})),
  // 이서연: 수집이용은 구버전, 위임 없음
  r('c2', 'collect_use', { consentDocumentId: 'cu-1', grantedAt: '2026-05-10T09:00' }),
  r('c2', 'unique_id'),
  r('c2', 'sensitive', { method: 'paper_upload', signatureId: null, evidenceFileId: 'file-7' }),
  r('c2', 'third_party'),
  // 박도윤: 민감정보 철회, 제3자 제공 거부
  ...FIVE.filter((t) => t !== 'third_party').map((t) =>
    r('c3', t, t === 'sensitive' ? { revokedAt: '2026-11-01T15:00' } : { method: 'untact_link' }),
  ),
  r('c3', 'third_party', { granted: false }),
  // 최하은: 기록 없음
];
