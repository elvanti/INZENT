// 설계사 약관·처리방침·위탁 동의 상태(FN-070, S07). 순수 함수: '지금'은 인자로 받는다.
// 규칙: 유형마다 지금 쓰이는 문서(currentConsentDocument)를 고르고, 마지막 재동의 필요 버전(requiresReconsent) 이후 버전에
// 동의한 적이 있으면 충족이다. 재동의가 필요 없는 개정(오탈자 등)은 이전 동의로 충족된다. 처음 버전은 언제나 동의가 필요하다.
import { currentConsentDocument, requireNow } from './status.js';
import { PLANNER_CONSENT_TYPES, type ConsentDocument } from './types.js';
import { parseConsentTime as t } from './validate.js';

export type PlannerConsentType = (typeof PLANNER_CONSENT_TYPES)[number];

/** 재동의 필요 여부까지 든 문서 행 */
export interface LegalDocument extends ConsentDocument {
  requiresReconsent: boolean;
}

/** app.user_legal_acceptance 한 행(acceptedAt은 DB now()) */
export interface LegalAcceptance {
  consentDocumentId: string;
  acceptedAt: string;
}

export interface PlannerLegalStatus {
  consentType: PlannerConsentType;
  /** 지금 쓰이는 문서. 없으면 동의받을 문서가 없다(pending=false) */
  current: LegalDocument | null;
  /** 충족시킨 동의(가장 최근 버전) */
  accepted: { document: LegalDocument; acceptedAt: string } | null;
  /** 지금 문서에 동의(또는 재동의)가 필요하다 */
  pending: boolean;
}

/** 설계사용 문서 3종의 동의 상태. now를 읽을 수 없으면 RangeError. */
export function resolvePlannerLegal(
  documents: LegalDocument[],
  acceptances: LegalAcceptance[],
  now: string,
): PlannerLegalStatus[] {
  const n = requireNow(now);
  return PLANNER_CONSENT_TYPES.map((consentType) => {
    const current = (currentConsentDocument(consentType, documents, now) as LegalDocument | undefined) ?? null;
    const ofType = documents.filter((d) => d.consentType === consentType && t(d.effectiveAt) <= n);
    // 재동의가 필요한 가장 늦은 버전(지금 문서까지). 이보다 앞선 버전의 동의로는 충족되지 않는다
    // (현재보다 늦게 시행됐다가 은퇴된 버전은 넣지 않는다: 되돌린 개정이 재동의를 요구하지 않게)
    const upto = current ? t(current.effectiveAt) : n;
    const floor = Math.max(
      -Infinity,
      ...ofType.filter((d) => d.requiresReconsent && t(d.effectiveAt) <= upto).map((d) => t(d.effectiveAt)),
    );
    let accepted: PlannerLegalStatus['accepted'] = null;
    for (const a of acceptances) {
      const d = ofType.find((x) => x.id === a.consentDocumentId);
      // 수락 시각은 DB가 찍는다(클라이언트 입력 아님). 앱·DB 시계 차이로 동의가 사라지지 않게 미래 여부는 보지 않는다
      if (!d) continue;
      if (!accepted || t(d.effectiveAt) > t(accepted.document.effectiveAt))
        accepted = { document: d, acceptedAt: a.acceptedAt };
    }
    const satisfied =
      accepted !== null && (accepted.document.id === current?.id || t(accepted.document.effectiveAt) >= floor);
    return { consentType, current, accepted, pending: current !== null && !satisfied };
  });
}
