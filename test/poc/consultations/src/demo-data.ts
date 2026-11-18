// 가상 데이터. 실제 사람·고객이 아니다. 화면 점검이 흔들리지 않도록 '지금'을 고정한다.
import type { Consultation, ConsultationViewer, ConsultStage, ConsultStatus } from '@bozone/shared';

export const NOW = '2026-11-17T14:00';
export const TENANT = 'tenant-demo';

export const plannerNames: Record<string, string> = { p1: '한설계', p2: '이설계' };

export const viewers: Record<string, { label: string; viewer: ConsultationViewer }> = {
  planner: { label: '한설계(설계사)', viewer: { tenantId: TENANT, userId: 'p1', role: 'planner' } },
  assistant: { label: '문보조(보조, 한설계 배정)', viewer: { tenantId: TENANT, userId: 'a1', role: 'assistant', assignedPlannerIds: ['p1'] } },
  owner: { label: '대표(열람만)', viewer: { tenantId: TENANT, userId: 'boss', role: 'owner' } },
  planner2: { label: '이설계(설계사)', viewer: { tenantId: TENANT, userId: 'p2', role: 'planner' } },
  other: { label: '다른 조직 사용자', viewer: { tenantId: 'tenant-x', userId: 'x1', role: 'owner' } },
};

type Row = [planner: string, customerId: string | null, name: string, phone: string | null, stage: ConsultStage, at: string, status: ConsultStatus, memo?: string, address?: string];

// prettier-ignore
const rows: Row[] = [
  ['p1', 'cu01', '김민준', '01020001001', 'phone', '2026-10-06T10:00', 'done', '지인 소개. 실손 점검 원함'],
  ['p1', 'cu01', '김민준', '01020001001', 'first_meeting', '2026-10-14T19:30', 'done', '', '서울 강남구 역삼로 10'],
  ['p1', 'cu01', '김민준', '01020001001', 'info_gathering', '2026-10-28T19:00', 'done', '기존 증권 3건 받음'],
  ['p1', 'cu01', '김민준', '01020001001', 'proposal', '2026-11-12T19:00', 'done', '암 진단비 보강안 제시'],
  ['p1', 'cu01', '김민준', '01020001001', 'contract', '2026-11-19T19:00', 'scheduled', '청약서 서명', '서울 강남구 역삼로 10'],
  ['p1', 'cu02', '이서연', '01020002002', 'phone', '2026-11-03T11:00', 'done'],
  ['p1', 'cu02', '이서연', '01020002002', 'first_meeting', '2026-11-10T14:00', 'done', '', '경기 성남시 분당구 판교역로 5'],
  ['p1', 'cu02', '이서연', '01020002002', 'info_gathering', '2026-11-14T15:00', 'scheduled', '증권 사진 받기로 함'],
  ['p1', 'cu03', '박지호', '01020003003', 'contract', '2026-10-20T10:00', 'done'],
  ['p1', 'cu03', '박지호', '01020003003', 'policy_delivery', '2026-11-04T18:00', 'done', '증권 전달, 바인더 드림'],
  ['p1', 'cu04', '최하은', '01020004004', 'phone', '2026-11-05T09:30', 'done'],
  ['p1', 'cu04', '최하은', '01020004004', 'first_meeting', '2026-11-08T13:00', 'canceled', '고객 사정으로 취소'],
  ['p1', 'cu04', '최하은', '01020004004', 'first_meeting', '2026-11-18T13:00', 'scheduled', '', '서울 마포구 월드컵북로 2'],
  ['p1', null, '정우진', '01020005005', 'phone', '2026-11-17T16:00', 'scheduled', '콜백 요청'],
  ['p1', null, '윤지아', '01020006006', 'phone', '2026-11-13T17:00', 'scheduled'],
  ['p1', 'cu07', '강도윤', '01020007007', 'proposal', '2026-11-06T20:00', 'done', '태아보험 비교'],
  ['p1', 'cu07', '강도윤', '01020007007', 'contract', '2026-11-21T11:00', 'scheduled'],
  ['p1', 'cu08', '조수아', '01020008008', 'other', '2026-11-09T12:00', 'done', '청구 서류 안내'],
  ['p1', 'cu08', '조수아', '01020008008', 'info_gathering', '2026-11-24T10:30', 'scheduled'],
  ['p1', 'cu09', '임시우', '01020009009', 'first_meeting', '2026-11-02T15:00', 'done'],
  ['p1', 'cu09', '임시우', '01020009009', 'proposal', '2026-11-26T19:00', 'scheduled'],
  ['p1', 'cu10', '한유나', '01020010010', 'policy_delivery', '2026-11-16T11:00', 'done'],
  ['p2', 'cu21', '오준서', '01030001001', 'phone', '2026-11-04T10:00', 'done'],
  ['p2', 'cu21', '오준서', '01030001001', 'first_meeting', '2026-11-11T14:00', 'done'],
  ['p2', 'cu22', '신예린', '01030002002', 'proposal', '2026-11-20T15:00', 'scheduled'],
  ['p2', 'cu23', '배현우', '01030003003', 'contract', '2026-11-15T10:00', 'scheduled'],
];

export function demoConsultations(): Consultation[] {
  return rows.map(([plannerUserId, customerId, customerName, phone, stage, at, status, memo = '', address], i) => ({
    id: `d${String(i + 1).padStart(3, '0')}`,
    tenantId: TENANT,
    plannerUserId,
    customerId,
    customerName,
    phone,
    stage,
    status,
    at,
    memo,
    place: address ? { address } : null,
  }));
}
