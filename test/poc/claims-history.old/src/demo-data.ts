// 가상 데이터. 실제 사람·고객·청구가 아니다. 화면 점검이 흔들리지 않도록 '지금'을 고정한다.
import type { ClaimRecord, ClaimTarget, ClaimViewer } from '@bozone/shared';

export const NOW = '2026-11-17T14:00';
export const TENANT = 'tenant-demo';

export const plannerNames: Record<string, string> = { p1: '한설계', p2: '이설계' };

export const viewers: Record<string, { label: string; viewer: ClaimViewer }> = {
  planner: { label: '한설계(설계사)', viewer: { tenantId: TENANT, userId: 'p1', role: 'planner' } },
  assistant: { label: '문보조(보조, 한설계 배정)', viewer: { tenantId: TENANT, userId: 'a1', role: 'assistant', assignedPlannerIds: ['p1'] } },
  owner: { label: '대표(조직 전체)', viewer: { tenantId: TENANT, userId: 'boss', role: 'owner' } },
  other: { label: '다른 조직 사용자', viewer: { tenantId: 'tenant-x', userId: 'x1', role: 'owner' } },
};

const INSURERS: Record<string, number> = {
  삼성화재: 1, 현대해상: 2, DB손해보험: 3, KB손해보험: 4, 메리츠화재: 5,
  한화생명: 11, 삼성생명: 12, 교보생명: 13, 신한라이프: 14, 라이나생명: 15,
};

type T = [name: string, status: ClaimTarget['status']];
type Row = {
  no: number; owner: string; status: ClaimRecord['status']; name: string; cu: string | null; line: ClaimRecord['line'];
  targets: T[]; day: string; paid?: number; paidAt?: string; reclaimOf?: number; deleted?: boolean; untact?: boolean; memo?: string;
};

// prettier-ignore
const rows: Row[] = [
  { no: 101, owner: 'p1', status: 'sent', name: '김민준', cu: 'cu01', line: 'non_life', targets: [['삼성화재', 'delivered']], day: '10-02', paid: 320_000, paidAt: '2026-10-15', memo: '통원 실비 3회분' },
  { no: 102, owner: 'p1', status: 'sent', name: '이서연', cu: 'cu02', line: 'life', targets: [['한화생명', 'delivered'], ['삼성생명', 'delivered']], day: '10-11' },
  { no: 103, owner: 'p1', status: 'partially_failed', name: '박지호', cu: 'cu03', line: 'non_life', targets: [['DB손해보험', 'delivered'], ['현대해상', 'failed']], day: '10-20' },
  { no: 104, owner: 'p1', status: 'failed', name: '최하은', cu: 'cu04', line: 'non_life', targets: [['KB손해보험', 'failed']], day: '10-28' },
  { no: 105, owner: 'p1', status: 'awaiting_signature', name: '정우진', cu: 'cu05', line: 'life', targets: [['교보생명', 'pending']], day: '11-03', untact: true },
  { no: 106, owner: 'p1', status: 'draft', name: '윤지아', cu: 'cu06', line: 'pet', targets: [['메리츠화재', 'pending']], day: '11-05' },
  { no: 107, owner: 'p1', status: 'signed', name: '강도윤', cu: 'cu07', line: 'non_life', targets: [['삼성화재', 'pending']], day: '11-08' },
  { no: 108, owner: 'p1', status: 'document_ready', name: '조수아', cu: 'cu08', line: 'non_life', targets: [['현대해상', 'document_ready'], ['DB손해보험', 'document_ready']], day: '11-10' },
  { no: 109, owner: 'p1', status: 'sending', name: '한유나', cu: 'cu10', line: 'life', targets: [['신한라이프', 'sending']], day: '11-12' },
  { no: 110, owner: 'p1', status: 'canceled', name: '임시우', cu: null, line: 'non_life', targets: [['삼성화재', 'canceled']], day: '11-13' },
  { no: 111, owner: 'p1', status: 'sent', name: '김민준', cu: 'cu01', line: 'non_life', targets: [['삼성화재', 'delivered']], day: '11-14', paid: 85_000, paidAt: '2026-11-16', reclaimOf: 101, memo: '추가 서류(진단서)' },
  { no: 112, owner: 'p1', status: 'document_ready', name: '이서연', cu: 'cu02', line: 'non_life', targets: [['KB손해보험', 'document_ready']], day: '11-15' },
  { no: 113, owner: 'p1', status: 'sent', name: '박지호', cu: 'cu03', line: 'non_life', targets: [['DB손해보험', 'delivered']], day: '11-16', deleted: true },
  { no: 114, owner: 'p2', status: 'sent', name: '오준서', cu: 'cu21', line: 'non_life', targets: [['메리츠화재', 'delivered']], day: '11-01', paid: 150_000, paidAt: '2026-11-10' },
  { no: 115, owner: 'p2', status: 'draft', name: '신예린', cu: 'cu22', line: 'life', targets: [['라이나생명', 'pending']], day: '11-09' },
];

const SENT_LIKE = ['sending', 'sent', 'partially_failed', 'failed'];

export function demoClaims(): ClaimRecord[] {
  return rows.map((r) => {
    const createdAt = `2026-${r.day}T10:00`;
    return {
      id: `c${r.no}`,
      tenantId: TENANT,
      ownerUserId: r.owner,
      createdByUserId: r.owner,
      claimNo: r.no,
      line: r.line,
      templateId: `tpl-${r.line}-1`,
      status: r.status,
      signMode: r.untact ? 'untact' : 'in_person',
      source: r.reclaimOf ? 'reclaim' : 'planner',
      reclaimOfId: r.reclaimOf ? `c${r.reclaimOf}` : null,
      insuredCustomerId: r.cu,
      insuredName: r.name,
      accidentType: r.line === 'pet' ? null : 'disease',
      accidentDate: `2026-${r.day.slice(0, 2)}-01`,
      values: {},
      targets: r.targets.map(([name, status], i) => ({ seq: i + 1, insurerId: INSURERS[name] ?? 0, insurerName: name, status })),
      memo: r.memo ?? '',
      paidAmountKrw: r.paid ?? null,
      paidAt: r.paidAt ?? null,
      submittedAt: SENT_LIKE.includes(r.status) ? `2026-${r.day}T11:00` : null,
      completedAt: r.status === 'sent' ? `2026-${r.day}T11:05` : null,
      createdAt,
      updatedAt: createdAt,
      deletedAt: r.deleted ? '2026-11-16T18:00' : null,
      version: 1,
    };
  });
}
