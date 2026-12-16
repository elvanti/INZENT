import { signaturePlan } from '@inzent/shared';
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';
import { HttpError } from '../../http-error.js';
import { findClaim, listParties } from './repo.js';
import { requirements } from './schemas.js';

/** 상태 변경과 링크 발급은 호출자가 먼저 청구를 잠근 뒤 현재 당사자와 서명을 검사한다. */
export async function claimSigners(tx: Tx, id: string, now: string) {
  const c = await findClaim(tx, id);
  if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
  if (c.templateReviewRequired)
    throw new HttpError(409, 'template_review_required', '재청구 양식의 내용을 확인하고 저장해 주세요.');
  const parties = await listParties(tx, id);
  const plan = signaturePlan(requirements(c, now), parties, c.values);
  if (plan.conflict) throw new HttpError(409, 'party_conflict', '청구 내용과 당사자의 동일인 지정을 확인해 주세요.');
  return { roles: plan.roles, mode: c.signMode, parties };
}

export async function requireSignatures(tx: Tx, id: string, now: string) {
  const { roles, mode } = await claimSigners(tx, id, now);
  const live = rowsOf<{ role: string; image: string }>(
    await tx.execute(sql`select party_role::text as role,image_file_id as image from app.signature
    where claim_id=${id} and method=${mode} and invalidated_at is null`),
  );
  const images = new Set(live.filter((s) => roles.includes(s.role)).map((s) => s.image));
  if (images.size !== roles.length || (mode === 'untact' && roles.some((r) => r !== 'insured')))
    throw new HttpError(
      409,
      'signatures_missing',
      '필수 당사자마다 서명을 받아 주세요. 피보험자 외 서명은 대면 방식으로 받습니다.',
    );
  return roles;
}
