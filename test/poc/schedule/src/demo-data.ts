// 가상 데이터. 실제 사람·고객이 아니다. 화면 점검이 흔들리지 않도록 '오늘'을 고정한다(2026-11-17 화요일).
import type { ScheduleConsultation, ScheduleCustomer, SchedulePolicy, ScheduleSources, ScheduleViewer } from '@bozone/shared';

export const TODAY = '2026-11-17';
export const TENANT = 'tenant-demo';

export const plannerNames: Record<string, string> = { p1: '한설계', p2: '이설계' };

export const viewers: Record<string, { label: string; viewer: ScheduleViewer }> = {
  planner: { label: '한설계(설계사)', viewer: { tenantId: TENANT, userId: 'p1', role: 'planner' } },
  assistant: { label: '문보조(보조, 한설계 배정)', viewer: { tenantId: TENANT, userId: 'a1', role: 'assistant', assignedPlannerIds: ['p1'] } },
  owner: { label: '대표(조직 전체)', viewer: { tenantId: TENANT, userId: 'boss', role: 'owner' } },
  planner2: { label: '이설계(설계사)', viewer: { tenantId: TENANT, userId: 'p2', role: 'planner' } },
  other: { label: '다른 조직 사용자', viewer: { tenantId: 'tenant-x', userId: 'x1', role: 'owner' } },
};

const cust = (p: Omit<ScheduleCustomer, 'tenantId'>): ScheduleCustomer => ({ tenantId: TENANT, ...p });

const customers: ScheduleCustomer[] = [
  cust({
    id: 'c01', ownerUserId: 'p1', name: '김민준', phone: '01020001001', birthDate: '1985-11-24',
    anniversaries: [{ id: 'a01', name: '결혼기념일', month: 12, day: 3, memo: '케이크 쿠폰' }],
    carInsurance: { date: '2026-12-05', company: '삼성', memo: '갱신 비교 견적' },
  }),
  cust({
    id: 'c02', ownerUserId: 'p1', name: '이서연', phone: '01020002002', birthDate: '1992-02-29',
    anniversaries: [{ id: 'a02', name: '첫 계약일', month: 11, day: 20 }],
    carInsurance: { date: '2026-11-29', company: '현대해상' },
  }),
  cust({ id: 'c03', ownerUserId: 'p1', name: '박지호', phone: '01020003003', birthDate: '1957-12-10' }),
  cust({
    id: 'c04', ownerUserId: 'p1', name: '최하은', phone: '01020004004', birthDate: '1990-11-17',
    disclaimerEnd: { date: '2026-11-30', memo: '암 진단비 감액 기간 끝' },
  }),
  cust({ id: 'c05', ownerUserId: 'p1', name: '정우진', phone: '01020005005', birthDate: null }),
  cust({
    id: 'c06', ownerUserId: 'p1', name: '윤지아', phone: '01020006006', birthDate: '1988-11-03',
    fireInsurance: { date: '2026-11-26', company: 'KB', memo: '상가 화재' },
  }),
  cust({ id: 'c07', ownerUserId: 'p1', name: '강도윤', phone: '01020007007', birthDate: '1979-12-25' }),
  cust({ id: 'c08', ownerUserId: 'p1', name: '조수아', phone: '01020008008', birthDate: '2001-11-28', carInsurance: { date: '2027-01-10', company: 'DB' } }),
  cust({ id: 'c21', ownerUserId: 'p2', name: '오준서', phone: '01030001001', birthDate: '1983-11-21', carInsurance: { date: '2026-12-01', company: '메리츠' } }),
  cust({ id: 'c22', ownerUserId: 'p2', name: '신예린', phone: '01030002002', birthDate: '1994-05-02' }),
];

const policies: SchedulePolicy[] = [
  { policyId: 'pol01', customerId: 'c01', productName: '든든종신보험', endDate: '2045-11-30', status: '유지' },
  { policyId: 'pol02', customerId: 'c03', productName: '건강플러스', endDate: '70세 만기', status: '유지' },
  { policyId: 'pol03', customerId: 'c03', productName: '실손의료비', endDate: '2026.12.15', status: '유지' },
  { policyId: 'pol04', customerId: 'c03', productName: '해지한 암보험', endDate: '2026-12-01', status: '해지' },
  { policyId: 'pol05', customerId: 'c05', productName: '치아보험', endDate: '100세 만기', status: '유지' },
  { policyId: 'pol06', customerId: 'c07', productName: '평생든든', endDate: '종신', status: '유지' },
  { policyId: 'pol21', customerId: 'c22', productName: '어린이보험', endDate: '2026-11-30', status: '유지' },
];

type Row = [id: string, planner: string, customerId: string | null, name: string, stage: string, at: string, status: ScheduleConsultation['status'], memo?: string];
// prettier-ignore
const consultRows: Row[] = [
  ['s1', 'p1', 'c01', '김민준', '계약체결', '2026-11-19T19:00', 'scheduled', '청약서 서명'],
  ['s2', 'p1', 'c02', '이서연', '정보수집', '2026-11-14T15:00', 'scheduled', '증권 사진 받기로 함'],
  ['s3', 'p1', 'c04', '최하은', '초회상담', '2026-11-18T13:00', 'scheduled'],
  ['s4', 'p1', 'c05', '정우진', '전화상담', '2026-11-17T16:00', 'scheduled', '콜백 요청'],
  ['s5', 'p1', 'c03', '박지호', '증권전달', '2026-11-04T18:00', 'done'],
  ['s6', 'p1', null, '임시우', '초회상담', '2026-11-26T19:00', 'scheduled', '지인 소개 가망 고객'],
  ['s7', 'p1', 'c06', '윤지아', '전화상담', '2026-11-08T10:00', 'canceled'],
  ['s21', 'p2', 'c22', '신예린', '상품제안', '2026-11-20T15:00', 'scheduled'],
];

const phones = new Map(customers.map((c) => [c.id, c.phone]));

export function demoSources(): ScheduleSources {
  return {
    customers,
    policies,
    consultations: consultRows.map(([id, plannerUserId, customerId, customerName, stageLabel, at, status, memo = '']) => ({
      id,
      tenantId: TENANT,
      plannerUserId,
      customerId,
      customerName,
      phone: customerId ? (phones.get(customerId) ?? null) : '01090009009',
      stageLabel,
      at,
      status,
      memo,
    })),
  };
}
