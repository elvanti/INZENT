import type { PartyRequirement } from './engine.js';

type Party = { role: string; sameAsRole: string | null };

/** 동일 지정은 양식이 허용한 연결만 쓴다. 당사자 미등록 시에도 수익자 관계 '본인'은 명시적인 동일 지정이다. */
export function signaturePlan(
  requirements: readonly PartyRequirement[],
  parties: readonly Party[],
  values: Record<string, unknown>,
) {
  const byRole = new Map(parties.map((p) => [p.role, p]));
  const roles = new Set<string>();
  const sources = new Map<string, string>();
  let conflict = false;
  for (const r of requirements) {
    if (!r.required || !r.signature) continue;
    const party = byRole.get(r.role);
    const same = party?.sameAsRole;
    const beneficiary = r.role === 'beneficiary';
    const self = beneficiary && !party && values.beneficiary_relation === 'self' && r.same_as.includes('insured');
    if (same && (!r.same_as.some((role) => role === same) || !byRole.has(same) || byRole.get(same)?.sameAsRole))
      conflict = true;
    if (beneficiary && same === 'insured' && values.beneficiary_relation && values.beneficiary_relation !== 'self')
      conflict = true;
    const signer = self ? 'insured' : (same ?? r.role);
    sources.set(r.role, signer);
    roles.add(signer);
  }
  return { roles: [...roles], sources, conflict };
}
