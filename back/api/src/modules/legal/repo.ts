// SQL만(ref.consent_document 설계사용 문서, app.user_legal_acceptance). tx를 첫 인자로 받고 PG 오류는 매핑하지 않는다.
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';
import { PLANNER_LEGAL } from '../../plugins/legal.js';

// 문서·동의 목록 SQL은 동의 관문(plugins/legal)과 같은 것을 쓴다
export { listAcceptances, listLegalDocuments, type LegalRow } from '../../plugins/legal.js';

export async function findLegalBodies(
  tx: Tx,
  ids: string[],
): Promise<Map<string, { body: string; bodySha256: string }>> {
  if (!ids.length) return new Map();
  const rows = rowsOf<{ id: string; body: string; sha: string }>(
    await tx.execute(sql`select id, body_text as body, encode(body_sha256, 'hex') as sha from ref.consent_document
                          where ${PLANNER_LEGAL} and id in (${sql.join(
                            ids.map((i) => sql`${i}::uuid`),
                            sql`, `,
                          )})`),
  );
  return new Map(rows.map((r) => [r.id, { body: r.body, bodySha256: r.sha }]));
}

/** 이미 동의한 문서는 그대로 둔다(멱등). 시행 중 문서인지는 트리거가 다시 확인한다 */
export async function insertAcceptances(tx: Tx, userId: string, ids: string[]): Promise<void> {
  for (const id of ids)
    await tx.execute(sql`insert into app.user_legal_acceptance (user_id, consent_document_id) values (${userId}, ${id})
                         on conflict (user_id, consent_document_id) do nothing`);
}
