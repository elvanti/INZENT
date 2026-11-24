// SQL만(ref.consent_document 설계사용 문서, app.user_legal_acceptance). tx를 첫 인자로 받고 PG 오류는 매핑하지 않는다.
import type { LegalAcceptance, LegalDocument, PlannerConsentType } from '@bozone/shared';
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';

export interface LegalRow extends LegalDocument {
  consentType: PlannerConsentType;
  retiredAt: string | null;
}

const iso = (s: string | null) => (s ? new Date(s).toISOString() : null);
const PLANNER = sql`consent_type in ('planner_terms', 'privacy_policy', 'processing_entrustment') and body_text is not null`;

/** 본문이 있는 설계사용 문서 전 버전(시행 전 포함, 판정은 shared가 now로) */
export async function listLegalDocuments(tx: Tx): Promise<LegalRow[]> {
  return rowsOf<LegalRow>(
    await tx.execute(sql`select id, consent_type as "consentType", version, effective_at::text as "effectiveAt",
                                retired_at::text as "retiredAt", requires_reconsent as "requiresReconsent"
                           from ref.consent_document where ${PLANNER} order by effective_at desc, version desc`),
  ).map((d) => ({ ...d, effectiveAt: iso(d.effectiveAt)!, retiredAt: iso(d.retiredAt) }));
}

export async function findLegalBodies(
  tx: Tx,
  ids: string[],
): Promise<Map<string, { body: string; bodySha256: string }>> {
  if (!ids.length) return new Map();
  const rows = rowsOf<{ id: string; body: string; sha: string }>(
    await tx.execute(sql`select id, body_text as body, encode(body_sha256, 'hex') as sha from ref.consent_document
                          where ${PLANNER} and id in (${sql.join(
                            ids.map((i) => sql`${i}::uuid`),
                            sql`, `,
                          )})`),
  );
  return new Map(rows.map((r) => [r.id, { body: r.body, bodySha256: r.sha }]));
}

/** 본인 동의 기록(RLS: 본인 행만) */
export async function listAcceptances(tx: Tx, userId: string): Promise<LegalAcceptance[]> {
  return rowsOf<LegalAcceptance>(
    await tx.execute(sql`select consent_document_id as "consentDocumentId", accepted_at::text as "acceptedAt"
                           from app.user_legal_acceptance where user_id = ${userId}`),
  ).map((a) => ({ ...a, acceptedAt: iso(a.acceptedAt)! }));
}

/** 이미 동의한 문서는 그대로 둔다(멱등). 시행 중 문서인지는 트리거가 다시 확인한다 */
export async function insertAcceptances(tx: Tx, userId: string, ids: string[]): Promise<void> {
  for (const id of ids)
    await tx.execute(sql`insert into app.user_legal_acceptance (user_id, consent_document_id) values (${userId}, ${id})
                         on conflict (user_id, consent_document_id) do nothing`);
}
