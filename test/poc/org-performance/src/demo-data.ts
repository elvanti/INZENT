// 화면 확인용 가상 조직 데이터. 실제 사람·고객이 아니다. 고정 시드라 매번 같은 숫자가 나온다.
import {
  addMonths,
  monthsBetween,
  type Member,
  type PerformanceContract,
  type PerformanceTarget,
  type PerformanceViewer,
  type Team,
  type YearMonth,
} from '@bozone/shared';

export const TENANT_ID = 't-demo-org';
/** 데이터가 끝나는 달(이번 달로 가정). */
export const DATA_MONTH: YearMonth = '2026-11';
const FIRST_MONTH: YearMonth = '2024-06';

export const teams: Team[] = [
  { id: 'team-1', tenantId: TENANT_ID, name: '강남1팀', leaderUserId: 'u-kim' },
  { id: 'team-2', tenantId: TENANT_ID, name: '강남2팀', leaderUserId: 'u-park' },
];

const m = (userId: string, name: string, role: Member['role'], teamId: string | null, active = true): Member => ({
  userId,
  tenantId: TENANT_ID,
  name,
  role,
  teamId,
  active,
});

export const members: Member[] = [
  m('u-owner', '이대표', 'owner', null),
  m('u-admin', '서실장', 'admin', null),
  m('u-kim', '김팀장', 'planner', 'team-1'),
  m('u-choi', '최설계', 'planner', 'team-1'),
  m('u-jung', '정설계', 'planner', 'team-1'),
  m('u-park', '박팀장', 'planner', 'team-2'),
  m('u-han', '한설계', 'planner', 'team-2'),
  m('u-yoon', '윤설계', 'planner', 'team-2', false),
  m('u-oh', '오설계', 'planner', null),
  m('u-asst', '문보조', 'assistant', null),
];

/** 설계사별 성향: 한 달 평균 완료 건수, 이탈 확률(계약당), 보험료 규모, 마지막 영업 달. */
const profiles: Record<string, { perMonth: number; churn: number; scale: number; until?: YearMonth }> = {
  'u-owner': { perMonth: 0.4, churn: 0.08, scale: 1.4 },
  'u-kim': { perMonth: 3.2, churn: 0.1, scale: 1.2 },
  'u-choi': { perMonth: 2.4, churn: 0.12, scale: 1 },
  'u-jung': { perMonth: 1.6, churn: 0.5, scale: 0.8 },
  'u-park': { perMonth: 2.8, churn: 0.09, scale: 1.1 },
  'u-han': { perMonth: 2.0, churn: 0.14, scale: 0.9 },
  'u-yoon': { perMonth: 1.8, churn: 0.22, scale: 0.9, until: '2026-06' },
  'u-oh': { perMonth: 1.2, churn: 0.11, scale: 1 },
};

const INSURERS = ['삼성생명', '한화생명', '교보생명', '삼성화재', 'DB손해보험', '현대해상', 'KB손해보험', '메리츠화재'];
const PRODUCTS = ['종신', '건강', '암', '어린이', '실손', '운전자', '연금'];

/** mulberry32: 작은 고정 시드 난수. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function poisson(r: () => number, mean: number) {
  const l = Math.exp(-mean);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= r();
  } while (p > l);
  return k - 1;
}

const day = (ym: YearMonth, d: number) => `${ym}-${String(d).padStart(2, '0')}`;

function generate(): PerformanceContract[] {
  const r = rng(20261117);
  const out: PerformanceContract[] = [];
  let seq = 0;
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)] as T;
  const premium = (scale: number) => Math.round(((20_000 + r() * r() * 280_000) * scale) / 1000) * 1000;

  for (const [plannerUserId, p] of Object.entries(profiles)) {
    const last = p.until ?? DATA_MONTH;
    for (let ym = FIRST_MONTH; monthsBetween(ym, last) >= 0; ym = addMonths(ym, 1)) {
      // 완료 계약
      for (let i = poisson(r, p.perMonth); i > 0; i--) {
        const d = 1 + Math.floor(r() * 28);
        const contractDate = day(ym, d);
        // 첫 납입은 계약일 또는 다음 달 초
        const firstPaidDate = r() < 0.25 ? day(addMonths(ym, 1), Math.min(d, 10)) : contractDate;
        const due = monthsBetween(ym, DATA_MONTH) + 1;
        let status: PerformanceContract['status'] = 'in_force';
        let paid = due;
        if (due > 1 && r() < p.churn * Math.min(1, due / 12)) {
          paid = 1 + Math.floor(r() * (due - 1));
          status = r() < 0.6 ? 'lapsed' : 'terminated';
        }
        out.push({
          id: `c-${++seq}`,
          tenantId: TENANT_ID,
          plannerUserId,
          status,
          monthlyPremium: premium(p.scale),
          expectedDate: null,
          contractDate,
          firstPaidDate,
          paidInstallments: paid,
          insurerName: pick(INSURERS),
          productName: pick(PRODUCTS),
        });
      }
      // 지난 예정 중 무산된 것
      if (monthsBetween(ym, DATA_MONTH) > 0 && r() < 0.35) {
        out.push({
          id: `c-${++seq}`,
          tenantId: TENANT_ID,
          plannerUserId,
          status: 'dropped',
          monthlyPremium: premium(p.scale),
          expectedDate: day(ym, 15),
          contractDate: null,
          firstPaidDate: null,
          paidInstallments: 0,
        });
      }
    }
    // 이번 달·다음 달 예정(퇴사자 제외)
    if (!p.until) {
      for (const ym of [DATA_MONTH, addMonths(DATA_MONTH, 1)]) {
        for (let i = 1 + poisson(r, p.perMonth * 0.6); i > 0; i--) {
          out.push({
            id: `c-${++seq}`,
            tenantId: TENANT_ID,
            plannerUserId,
            status: 'planned',
            monthlyPremium: premium(p.scale),
            expectedDate: day(ym, 1 + Math.floor(r() * 28)),
            contractDate: null,
            firstPaidDate: null,
            paidInstallments: 0,
          });
        }
      }
    }
  }
  return out;
}

export const contracts: PerformanceContract[] = generate();

/** 월 목표(최근 12개월). 설계사·팀·조직 목표. */
export const targets: PerformanceTarget[] = (() => {
  const base: Record<string, number> = {
    'u-kim': 600_000,
    'u-choi': 450_000,
    'u-jung': 300_000,
    'u-park': 550_000,
    'u-han': 350_000,
    'u-oh': 220_000,
  };
  const list: PerformanceTarget[] = [];
  for (let i = 0; i < 12; i++) {
    const month = addMonths(DATA_MONTH, -i);
    for (const [userId, premium] of Object.entries(base)) list.push({ month, userId, premium });
    list.push({ month, teamId: 'team-1', premium: 1_350_000 });
    list.push({ month, teamId: 'team-2', premium: 1_150_000 });
    list.push({ month, premium: 2_900_000 });
  }
  return list;
})();

/** 화면에서 고르는 "보는 사람". */
export const viewers: { key: string; label: string; viewer: PerformanceViewer }[] = [
  { key: 'owner', label: '이대표 (대표)', viewer: { tenantId: TENANT_ID, userId: 'u-owner', role: 'owner' } },
  { key: 'admin', label: '서실장 (관리자)', viewer: { tenantId: TENANT_ID, userId: 'u-admin', role: 'admin' } },
  { key: 'leader', label: '김팀장 (강남1팀장)', viewer: { tenantId: TENANT_ID, userId: 'u-kim', role: 'planner' } },
  { key: 'planner', label: '한설계 (설계사)', viewer: { tenantId: TENANT_ID, userId: 'u-han', role: 'planner' } },
  {
    key: 'assistant',
    label: '문보조 (보조, 최·정 배정)',
    viewer: { tenantId: TENANT_ID, userId: 'u-asst', role: 'assistant', assignedPlannerIds: ['u-choi', 'u-jung'] },
  },
  {
    key: 'other',
    label: '다른 조직 사용자',
    viewer: { tenantId: 't-other', userId: 'u-x', role: 'owner' },
  },
];
