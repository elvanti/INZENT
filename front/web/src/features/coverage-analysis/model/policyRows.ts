// 고객 상세 가입내역 카드(시안 08 고객 상세-01)의 보험 줄: 고객 링크 조회 계약·자동차보험 + 저장한 증권.
// 같은 계약(보험사·온전한 증권번호가 같음)은 조회 쪽만 남긴다. 신규 제안(planned)은 가입내역이 아니라 뺀다.
import { normalizeInsurerName, type CarContract, type InsuranceContract } from '@yuzu/shared';

/** 저장한 증권(app.policy)에서 이 카드에 쓰는 칸 */
export interface SavedPolicyRowSource {
  id: string;
  insurerName: string | null;
  productName: string;
  policyNumber: string | null;
  premiumKrw: number | null;
  contractStatus: 'existing' | 'planned' | 'new';
  keepStatus: 'in_force' | 'lapsed' | 'terminated';
  maturityDate: string | null;
}

/** 도넛·색 표시 색(토큰 bg-chart-*). 정상이 아닌 계약은 muted */
export type PolicyColor = '1' | '2' | '3' | '4' | 'muted';

export interface PolicyRow {
  key: string;
  name: string;
  insurer: string;
  /** 월 보험료(원). 정상이 아니거나 모르면 null */
  monthly: number | null;
  live: boolean;
  /** 정상이 아닐 때 상태 글자(실효·해지 등) */
  status: string | null;
  /** 오른쪽 아래 'YYYY.MM 만기'·'종신'(모르면 null) */
  until: string | null;
  car: boolean;
  color: PolicyColor;
}

const ym = (ymd: string) => `${ymd.slice(0, 4)}.${ymd.slice(5, 7)}`;
const num = (v: string | null | undefined) => v?.replace(/[\s-]/g, '') ?? '';
const complete = (v: string) => /^[A-Za-z0-9]+$/.test(v) && !/[xX*]{2,}/.test(v);
/** 시안의 색 차례: 진한 파랑 → 중간 → 옅은 → 그 사이 */
const PALETTE: PolicyColor[] = ['1', '3', '4', '2'];

/** 자동차보험 1회 보험료 → 월(월납 그대로, 연납 ÷12, 그 밖은 모름) */
function carMonthly(c: CarContract): number | null {
  if (c.premium === null || !c.paymentCycle) return null;
  if (/월/.test(c.paymentCycle)) return c.premium;
  if (/연|년/.test(c.paymentCycle)) return Math.round(c.premium / 12);
  return null;
}

export function policyRowsOf(
  linked: readonly InsuranceContract[] | null,
  cars: readonly CarContract[] | null,
  saved: readonly SavedPolicyRowSource[],
): PolicyRow[] {
  const rows: Omit<PolicyRow, 'color'>[] = [];
  (linked ?? []).forEach((c, i) =>
    rows.push({
      key: `linked:${i}`,
      name: c.productName,
      insurer: c.insurerName,
      monthly: c.active ? c.monthlyPremium : null,
      live: c.active,
      status: c.active ? null : c.status || '해지',
      until: c.endDate ? `${ym(c.endDate)} 만기` : c.lifetime ? '종신' : null,
      car: false,
    }),
  );
  (cars ?? []).forEach((c, i) =>
    rows.push({
      key: `car:${i}`,
      name: c.productName || '자동차보험',
      insurer: c.insurerName,
      monthly: c.active ? carMonthly(c) : null,
      live: c.active,
      status: c.active ? null : c.status || '해지',
      until: c.endDate ? `${ym(c.endDate)} 만기` : null,
      car: true,
    }),
  );
  const known = [...(linked ?? []), ...(cars ?? [])]
    .map((c) => `${normalizeInsurerName(c.insurerName)}|${num(c.policyNumber)}`)
    .filter((k) => complete(k.split('|')[1]!));
  for (const p of saved) {
    if (p.contractStatus === 'planned') continue;
    const no = num(p.policyNumber);
    if (p.insurerName && complete(no) && known.includes(`${normalizeInsurerName(p.insurerName)}|${no}`)) continue;
    const live = p.keepStatus === 'in_force';
    rows.push({
      key: `saved:${p.id}`,
      name: p.productName,
      insurer: p.insurerName ?? '',
      monthly: live ? p.premiumKrw : null,
      live,
      status: live ? null : p.keepStatus === 'lapsed' ? '실효' : '해지',
      until: p.maturityDate ? `${ym(p.maturityDate)} 만기` : null,
      car: false,
    });
  }
  // 정상 계약이 먼저(월 보험료 큰 순), 그다음 정상이 아닌 것
  const sorted = [...rows].sort((a, b) =>
    a.live !== b.live ? (a.live ? -1 : 1) : (b.monthly ?? -1) - (a.monthly ?? -1),
  );
  let n = 0;
  return sorted.map((r) => ({ ...r, color: r.live ? PALETTE[n++ % PALETTE.length]! : 'muted' }));
}

/** 정상 계약 월 보험료 합 */
export const monthlyTotal = (rows: readonly PolicyRow[]) => rows.reduce((a, r) => a + (r.monthly ?? 0), 0);
