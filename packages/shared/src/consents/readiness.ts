import { requireNow, resolveConsentStatus, type ConsentStatus, type ConsentStatusOptions } from './status.js';
import { CONSENT_TYPES, CUSTOMER_CONSENT_TYPES } from './types.js';
import type { ConsentDocument, ConsentIssue, ConsentRecord, ConsentType } from './types.js';
import { parseConsentTime as t } from './validate.js';

export interface ConsentSubjectReadiness {
  customerId: string;
  ready: boolean;
  statuses: ConsentStatus[];
  /** 유효하지 않은 고객용 동의 종류 */
  missing: ConsentType[];
}

export interface ConsentReadiness {
  ready: boolean;
  subjects: ConsentSubjectReadiness[];
  issues: ConsentIssue[];
}

/** 청구 당사자마다 고객용 동의 5종이 모두 유효한지 점검한다. 애매하면 불가 쪽으로 판정. */
export function checkClaimConsents(input: {
  subjectIds: string[];
  records: ConsentRecord[];
  documents: ConsentDocument[];
  now: string;
  options?: ConsentStatusOptions;
}): ConsentReadiness {
  const { records, documents, now, options } = input;
  const ids = [...new Set(input.subjectIds)];
  const issues: ConsentIssue[] = [];
  if (ids.length === 0) {
    issues.push({ code: 'no_subjects', message: '동의를 확인할 청구 당사자가 없습니다.' });
  }
  if (Number.isNaN(t(now))) {
    return {
      ready: false,
      subjects: [],
      issues: [{ code: 'invalid_now', message: `기준 시각을 읽을 수 없습니다: ${now}` }],
    };
  }
  const known = new Set(documents.map((d) => d.id));
  // 고객별로 한 번 묶는다(고객·동의 종류마다 전체 기록을 다시 거르지 않게)
  const byCustomer = new Map<string, typeof records>();
  for (const r of records) {
    const list = byCustomer.get(r.customerId);
    if (list) list.push(r);
    else byCustomer.set(r.customerId, [r]);
  }

  const subjects = ids.map((customerId) => {
    const mine = byCustomer.get(customerId) ?? [];
    const statuses = CUSTOMER_CONSENT_TYPES.map((type) =>
      resolveConsentStatus(customerId, type, mine, documents, now, options),
    );
    const missing = statuses.filter((s) => s.state !== 'valid').map((s) => s.consentType);
    const orphan = mine.filter((r) => !known.has(r.consentDocumentId));
    for (const r of orphan) {
      issues.push({
        code: 'unknown_document',
        message: `고객 ${customerId}의 동의 기록(${r.id})이 등록되지 않은 동의서를 가리킵니다.`,
      });
    }
    return { customerId, ready: missing.length === 0 && orphan.length === 0, statuses, missing };
  });

  return { ready: ids.length > 0 && subjects.every((s) => s.ready), subjects, issues };
}

export interface ExpiringConsent {
  customerId: string;
  consentType: ConsentType;
  expiresAt: string;
  daysLeft: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** 지금 유효하고 (now, now+withinDays] 안에 만료되는 동의. 만료 순. */
export function listExpiringConsents(input: {
  records: ConsentRecord[];
  documents: ConsentDocument[];
  now: string;
  withinDays: number;
  options?: ConsentStatusOptions;
}): ExpiringConsent[] {
  const { records, documents, now, withinDays, options } = input;
  const n = requireNow(now);
  const limit = n + withinDays * DAY;
  const out: ExpiringConsent[] = [];
  for (const customerId of new Set(records.map((r) => r.customerId))) {
    for (const consentType of CONSENT_TYPES) {
      const s = resolveConsentStatus(customerId, consentType, records, documents, now, options);
      const exp = s.record?.expiresAt;
      if (s.state !== 'valid' || !exp) continue;
      const e = t(exp);
      if (e > n && e <= limit)
        out.push({ customerId, consentType, expiresAt: exp, daysLeft: Math.ceil((e - n) / DAY) });
    }
  }
  return out.sort((a, b) => t(a.expiresAt) - t(b.expiresAt));
}
