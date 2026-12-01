// 약관 동의 강제(FN-070 검토 M1). requireTenant(조직 업무 API의 단일 관문)가 부른다. 판정은 shared resolvePlannerLegal.
// 이 관문을 지나지 않는 /me·/me/legal*·/auth/*·공개 /legal/*·/public/sign/*은 동의 전에도 쓸 수 있다.
// 설계사용 문서가 하나도 없으면(시드 전) 동의할 것이 없어 막지 않는다. 문서 SQL의 단일 원천이다(modules/legal/repo가 다시 쓴다).
import { resolvePlannerLegal, type LegalAcceptance, type LegalDocument, type PlannerConsentType } from '@bozone/shared';
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../db.js';

export interface LegalRow extends LegalDocument {
  consentType: PlannerConsentType;
  retiredAt: string | null;
}

const iso = (s: string | null) => (s ? new Date(s).toISOString() : null);
export const PLANNER_LEGAL = sql`consent_type in ('planner_terms', 'privacy_policy', 'processing_entrustment') and body_text is not null`;

/** 본문이 있는 설계사용 문서 전 버전(시행 전 포함, 판정은 shared가 now로). 같은 시행 시각이면 숫자가 큰 버전(v10 > v9)이 앞 */
export async function listLegalDocuments(tx: Tx): Promise<LegalRow[]> {
  return rowsOf<LegalRow>(
    await tx.execute(sql`select id, consent_type as "consentType", version, effective_at::text as "effectiveAt",
                                retired_at::text as "retiredAt", requires_reconsent as "requiresReconsent"
                           from ref.consent_document where ${PLANNER_LEGAL}
                          order by effective_at desc, length(version) desc, version desc`),
  ).map((d) => ({ ...d, effectiveAt: iso(d.effectiveAt)!, retiredAt: iso(d.retiredAt) }));
}

/** 본인 동의 기록(RLS: 본인 행만) */
export async function listAcceptances(tx: Tx, userId: string): Promise<LegalAcceptance[]> {
  return rowsOf<LegalAcceptance>(
    await tx.execute(sql`select consent_document_id as "consentDocumentId", accepted_at::text as "acceptedAt"
                           from app.user_legal_acceptance where user_id = ${userId}`),
  ).map((a) => ({ ...a, acceptedAt: iso(a.acceptedAt)! }));
}

/** 시행 중 문서에 동의(재동의)가 필요한가 */
export async function isLegalPending(tx: Tx, userId: string, nowIso: string): Promise<boolean> {
  const docs = await listLegalDocuments(tx);
  if (!docs.length) return false;
  return resolvePlannerLegal(docs, await listAcceptances(tx, userId), nowIso).some((s) => s.pending);
}
