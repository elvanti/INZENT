import { resolveParties, signaturePlan, type ClaimTemplate } from '@inzent/shared';

type PartyList = {
  items: readonly { role: string; sameAsRole: string | null }[];
  roles?: readonly { role: string; required: boolean }[];
};

/** 고객의 생년월일을 읽을 수 있는 서버의 필수 여부를 우선하고, 배치만 미리 볼 때에는 저장된 친권 값으로 판단한다. */
export function claimSignaturePlan(
  template: ClaimTemplate,
  values: Record<string, unknown>,
  accidentType: string | null | undefined,
  parties: PartyList,
) {
  const requirements = resolveParties(template, values, {
    accident_type: accidentType,
    insured_is_minor: values.guardian_mode != null,
  });
  return signaturePlan(
    requirements.map((r) => ({
      ...r,
      required: parties.roles?.find((p) => p.role === r.role)?.required ?? r.required,
    })),
    parties.items,
    values,
  );
}
