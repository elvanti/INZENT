// 청구 작성 화면의 규칙 중 화면과 무관한 부분(기본값, 치아보험 판정, 보험사 선택 가능 여부).
import type { SavedCustomer } from '../data/customers';
import type { Insurer } from '../data/insurers';
import type { Template } from '../data/templates';

export type FormValues = Record<string, unknown>;

/**
 * 프로토타입 템플릿들이 공통으로 쓰는 필드·섹션 key.
 * 화면과 인쇄물이 특정 key 에 기대는 곳은 모두 이 이름을 거친다(엔진은 이 key 를 모른다).
 */
export const KEYS = {
  category: 'claim_category',
  date: 'accident_date',
  detail: 'accident_detail',
  payoutMethod: 'payout_method',
  payoutHolder: 'payout_holder',
} as const;
export const SECTIONS = { reason: 'reason', payout: 'payout' } as const;

const DENTAL = 'dental';

/** 템플릿을 처음 열 때 채워 두는 값. 템플릿에 그 필드가 있을 때만 넣는다(없는 key 는 엔진이 오류로 본다). */
export function defaultValues(t: Template, customer: SavedCustomer, today: string): FormValues {
  const out: FormValues = {};
  for (const f of t.fields) {
    if (f.key === KEYS.date && f.type === 'date') out[f.key] = today;
    else if (f.key === KEYS.payoutMethod && f.options?.some((o) => o.value === 'registered')) out[f.key] = 'registered';
    else if (f.key === KEYS.payoutHolder && f.type === 'text') out[f.key] = customer.name;
    else if (f.key === KEYS.category && f.type === 'radio' && f.options?.[0]) out[f.key] = f.options[0].value;
  }
  return out;
}

/** 치아보험 청구인지: 치아보험 전용 종목이거나, 청구 구분에서 치아보험을 골랐을 때. */
export function isDentalClaim(t: Pick<Template, 'line'>, values: FormValues): boolean {
  return t.line === DENTAL || values[KEYS.category] === DENTAL;
}

/** 보험사 목록에 한 번이라도 나오는 종목. 여기에 없는 종목(편집기에서 새로 만든 업권)은 종목 제한을 걸지 않는다. */
export function linesInUse(insurers: readonly Insurer[]): Set<string> {
  return new Set(insurers.flatMap((i) => i.supportedLines));
}

export type Ineligibility = 'no_dental' | 'line_unsupported';

/** 이 청구를 받을 수 없는 보험사면 이유를, 받을 수 있으면 null 을 준다. */
export function ineligibility(
  insurer: Insurer,
  line: string,
  dental: boolean,
  knownLines: ReadonlySet<string>,
): Ineligibility | null {
  if (dental && !insurer.hasDentalInsurance) return 'no_dental';
  if (knownLines.has(line) && !insurer.supportedLines.includes(line)) return 'line_unsupported';
  return null;
}

export const INELIGIBILITY_LABELS: Record<Ineligibility, string> = {
  no_dental: '치아보험 없음 (치과치료확인서 미보유)',
  line_unsupported: '이 종목은 취급하지 않음',
};
