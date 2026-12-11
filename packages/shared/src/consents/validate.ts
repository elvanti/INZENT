import type { ConsentDocument, ConsentIssue, ConsentRecord } from './types.js';

const TIME_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3})\d*)?)?)?(Z|[+-]\d{2}:\d{2})?$/;
const KST_MINUTES = 9 * 60;

/**
 * 동의 엔진의 시각 해석. 실행하는 기계의 시간대와 무관하다.
 * - `Z`·`±hh:mm`이 붙으면 그대로, 없으면 한국 시간(+09:00)으로 본다. 날짜만 있으면 그날 0시(한국 시간).
 * - 형식이 다르거나 없는 날짜(2월 30일 등)면 NaN.
 */
export function parseConsentTime(iso: string | null | undefined): number {
  const m = typeof iso === 'string' ? TIME_RE.exec(iso) : null;
  if (!m) return NaN;
  const [y, mo, d, h = 0, mi = 0, s = 0] = m
    .slice(1, 7)
    .map((v) => (v === undefined ? undefined : Number(v))) as number[];
  const ms = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
  const local = Date.UTC(y!, mo! - 1, d!, h, mi, s, ms);
  const back = new Date(local);
  if (
    back.getUTCFullYear() !== y ||
    back.getUTCMonth() !== mo! - 1 ||
    back.getUTCDate() !== d ||
    h > 23 ||
    mi > 59 ||
    s > 59
  ) {
    return NaN;
  }
  const zone = m[8];
  let offset = KST_MINUTES;
  if (zone === 'Z') offset = 0;
  else if (zone) {
    const [oh, om] = zone.slice(1).split(':').map(Number) as [number, number];
    if (oh > 23 || om > 59) return NaN;
    offset = (zone.startsWith('-') ? -1 : 1) * (oh * 60 + om);
  }
  return local - offset * 60_000;
}

const t = parseConsentTime;
const bad = (v: string | null | undefined) => Number.isNaN(parseConsentTime(v));
const present = (v: string | null | undefined): v is string => v !== null && v !== undefined;

/** 기록·문서의 날짜 중 읽을 수 없는 것이 있는지. */
export function hasInvalidConsentDate(record: ConsentRecord, document?: ConsentDocument): boolean {
  return (
    bad(record.grantedAt) ||
    bad(record.createdAt) ||
    (present(record.expiresAt) && bad(record.expiresAt)) ||
    (present(record.revokedAt) && bad(record.revokedAt)) ||
    (!!document && (bad(document.effectiveAt) || (present(document.retiredAt) && bad(document.retiredAt))))
  );
}

/** 동의 기록 한 건의 형식 검증. 빈 배열이면 정상. */
export function validateConsentRecord(record: ConsentRecord, documents: ConsentDocument[]): ConsentIssue[] {
  const issues: ConsentIssue[] = [];
  const doc = documents.find((d) => d.id === record.consentDocumentId);

  if (record.method === 'paper_upload') {
    if (!record.evidenceFileId)
      issues.push({ code: 'missing_evidence', message: '종이 동의서는 스캔 파일이 있어야 합니다.' });
  } else if (record.method === 'untact_link' && record.unclaimedRequestId) {
    // 미청구 조회 링크에서 받은 동의: 근거는 확인 통과한 링크(DB 트리거가 같은 고객·발급자인지 본다)
  } else if (!record.signatureId) {
    issues.push({ code: 'missing_signature', message: '서명으로 받은 동의는 서명 기록이 있어야 합니다.' });
  }

  if (hasInvalidConsentDate(record, doc)) {
    issues.push({ code: 'invalid_date', message: '동의 기록이나 동의서의 날짜를 읽을 수 없습니다.' });
    if (!doc) issues.push({ code: 'unknown_document', message: '등록되지 않은 동의서 버전을 가리킵니다.' });
    return issues;
  }

  const granted = t(record.grantedAt);
  if (record.expiresAt && t(record.expiresAt) < granted)
    issues.push({ code: 'expires_before_granted', message: '만료일이 동의일보다 앞섭니다.' });
  if (record.revokedAt && t(record.revokedAt) < granted)
    issues.push({ code: 'revoked_before_granted', message: '철회일이 동의일보다 앞섭니다.' });

  if (!doc) {
    issues.push({ code: 'unknown_document', message: '등록되지 않은 동의서 버전을 가리킵니다.' });
  } else if (granted < t(doc.effectiveAt) || (doc.retiredAt && granted >= t(doc.retiredAt))) {
    issues.push({
      code: 'outside_document_period',
      message: '동의서가 쓰이던 기간 밖에서 받은 동의입니다.',
    });
  }
  return issues;
}
