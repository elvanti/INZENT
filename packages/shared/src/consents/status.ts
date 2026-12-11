import type { ConsentDocument, ConsentIssue, ConsentRecord, ConsentType } from './types.js';
import { hasInvalidConsentDate, parseConsentTime as t, validateConsentRecord } from './validate.js';

export type ConsentState = 'valid' | 'revoked' | 'expired' | 'refused' | 'invalid' | 'missing';

export const CONSENT_STATE_LABELS: Record<ConsentState, string> = {
  valid: '유효',
  revoked: '철회',
  expired: '만료',
  refused: '거부',
  invalid: '기록 오류',
  missing: '없음',
};

export interface ConsentStatus {
  consentType: ConsentType;
  state: ConsentState;
  record?: ConsentRecord;
  document?: ConsentDocument;
  /** 기록이 가리키는 문서가 지금 쓰이는 버전이 아님 */
  outdated: boolean;
  issues: ConsentIssue[];
}

export interface ConsentStatusOptions {
  /** 켜면 구버전 동의를 무효로 본다. 기본 false [법률·보안 검토] */
  requireCurrentVersion?: boolean;
}

/** now 시점에 쓰이는 문서(효력 발생, 미은퇴) 중 effectiveAt이 가장 늦은 것. */
export function currentConsentDocument(
  consentType: ConsentType,
  documents: ConsentDocument[],
  now: string,
): ConsentDocument | undefined {
  const n = requireNow(now);
  let best: ConsentDocument | undefined;
  for (const d of documents) {
    if (d.consentType !== consentType || Number.isNaN(t(d.effectiveAt)) || t(d.effectiveAt) > n) continue;
    if (d.retiredAt && t(d.retiredAt) <= n) continue;
    if (!best || t(d.effectiveAt) > t(best.effectiveAt)) best = d;
  }
  return best;
}

/** now를 읽을 수 없으면 RangeError. */
export function requireNow(now: string): number {
  const n = t(now);
  if (Number.isNaN(n)) throw new RangeError(`읽을 수 없는 기준 시각: ${now}`);
  return n;
}

/** 최신 기록: grantedAt이 가장 늦은 것, 동률이면 createdAt이 늦은 것, 그래도 같으면 거부(granted=false)가 이긴다. */
export function latestConsentRecord(records: ConsentRecord[]): ConsentRecord | undefined {
  let best: ConsentRecord | undefined;
  for (const r of records) {
    if (!best) {
      best = r;
      continue;
    }
    const d = t(r.grantedAt) - t(best.grantedAt);
    const c = t(r.createdAt) - t(best.createdAt);
    if (d > 0 || (d === 0 && (c > 0 || (c === 0 && !r.granted && best.granted)))) best = r;
  }
  return best;
}

export function resolveConsentStatus(
  customerId: string,
  consentType: ConsentType,
  records: ConsentRecord[],
  documents: ConsentDocument[],
  now: string,
  options: ConsentStatusOptions = {},
): ConsentStatus {
  const docIds = new Set(documents.filter((d) => d.consentType === consentType).map((d) => d.id));
  const n = requireNow(now);
  const candidates = records.filter((r) => r.customerId === customerId && docIds.has(r.consentDocumentId));
  // 날짜를 읽을 수 없는 기록이 하나라도 있으면 어느 기록이 최신인지 알 수 없으므로 막는다.
  const broken = candidates.find((r) =>
    hasInvalidConsentDate(
      r,
      documents.find((d) => d.id === r.consentDocumentId),
    ),
  );
  // 지금보다 뒤에 받은 것으로 적힌 기록(#17 B1)도 막는다. 최신 순서를 믿을 수 없고, 미래 거부가 과거 유효를 가리는 것도 피한다.
  const future = candidates.find((r) => t(r.grantedAt) > n);
  const record = broken ?? future ?? latestConsentRecord(candidates);
  if (!record) return { consentType, state: 'missing', outdated: false, issues: [] };

  const document = documents.find((d) => d.id === record.consentDocumentId);
  const current = currentConsentDocument(consentType, documents, now);
  const outdated = current?.id !== record.consentDocumentId;
  const base = { consentType, record, document, outdated };

  const issues = validateConsentRecord(record, documents);
  if (issues.length > 0) return { ...base, state: 'invalid', issues };
  if (t(record.grantedAt) > n) {
    return {
      ...base,
      state: 'invalid',
      issues: [{ code: 'granted_in_future', message: '동의 시각이 현재보다 뒤입니다. 기록을 확인해 주세요.' }],
    };
  }
  if (!record.granted) return { ...base, state: 'refused', issues: [] };
  if (record.revokedAt && t(record.revokedAt) <= n) return { ...base, state: 'revoked', issues: [] };
  if (record.expiresAt && t(record.expiresAt) <= n) return { ...base, state: 'expired', issues: [] };
  // 받은 문서 뒤에 시행된 재동의 요구 개정이 하나라도 있으면 이전 버전 동의로는 유효하지 않다
  // (그 뒤 개정이 재동의를 요구하지 않아도 기준은 마지막 재동의 개정이다. legal.ts·DB 0052 와 같은 규칙)
  const upto = current ? t(current.effectiveAt) : n;
  const reconsentAfter =
    document !== undefined &&
    documents.some(
      (d) =>
        d.consentType === consentType &&
        d.requiresReconsent &&
        t(d.effectiveAt) > t(document.effectiveAt) &&
        t(d.effectiveAt) <= upto,
    );
  if (outdated && (options.requireCurrentVersion || reconsentAfter)) {
    return {
      ...base,
      state: 'invalid',
      issues: [{ code: 'outdated_version', message: '새 버전 동의서로 다시 받아야 합니다.' }],
    };
  }
  return { ...base, state: 'valid', issues: [] };
}
