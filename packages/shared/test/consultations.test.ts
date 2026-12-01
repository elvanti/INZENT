import { describe, expect, it } from 'vitest';
import {
  CONSULT_STAGES,
  CONSULT_STAGE_LABELS,
  cancelConsultation,
  canEditConsultation,
  canViewConsultation,
  consultationState,
  customerProgress,
  filterConsultations,
  filterVisibleConsultations,
  findTimeConflicts,
  formatTime12,
  isValidLocalDate,
  markConsultationDone,
  normalizeConsultPhone,
  parseConsultationInput,
  registrablePlannerIds,
  summarizeConsultations,
  toTime24,
  type Consultation,
  type ConsultationViewer,
} from '../src/index.js';

const T1 = 'tenant-1';
const NOW = '2026-11-17T14:00';

let seq = 0;
const consult = (p: Partial<Consultation> & Pick<Consultation, 'stage' | 'at'>): Consultation => ({
  id: `c${String(++seq).padStart(3, '0')}`,
  tenantId: T1,
  plannerUserId: 'p1',
  customerId: 'cu1',
  customerName: '홍길동',
  phone: '01012345678',
  status: 'scheduled',
  memo: '',
  place: null,
  ...p,
});

describe('상담등록 입력', () => {
  const base = {
    customerName: '  홍  길동 ',
    phone: '010-1234-5678',
    stage: 'first_meeting',
    date: '2026-11-20',
    noon: 'pm',
    hour: '2',
    minute: '05',
    memo: '  보장 점검 희망  ',
    address: '서울 강남구 테헤란로 1',
    addressDetail: '',
  };

  it('정리한 값을 돌려준다', () => {
    const r = parseConsultationInput(base);
    expect(r).toEqual({
      ok: true,
      value: {
        customerId: null,
        customerName: '홍 길동',
        phone: '01012345678',
        stage: 'first_meeting',
        at: '2026-11-20T14:05',
        memo: '보장 점검 희망',
        place: { address: '서울 강남구 테헤란로 1' },
      },
    });
  });

  it('필수 칸이 비면 칸별 오류를 모두 돌려준다', () => {
    const r = parseConsultationInput({});
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field)).toEqual(['customerName', 'stage', 'date', 'time']);
  });

  it('잘못된 전화·날짜·분·상세주소만', () => {
    const r = parseConsultationInput({ ...base, phone: '12-34', date: '2026-02-30', minute: '07', address: '', addressDetail: '3층' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field)).toEqual(['phone', 'date', 'time', 'address']);
  });

  it('없는 단계는 거부', () => {
    const r = parseConsultationInput({ ...base, stage: 'lunch' });
    expect(r.ok).toBe(false);
  });

  it('상담내용 4,000자 초과는 거부, 4,000자는 허용', () => {
    expect(parseConsultationInput({ ...base, memo: 'a'.repeat(4000) }).ok).toBe(true);
    expect(parseConsultationInput({ ...base, memo: 'a'.repeat(4001) }).ok).toBe(false);
  });

  it('등록 고객 id·상세주소 유지, 전화 비우면 null', () => {
    const r = parseConsultationInput({ ...base, customerId: 'cu9', phone: '', addressDetail: ' 3층 ' });
    expect(r.ok && r.value).toMatchObject({ customerId: 'cu9', phone: null, place: { address: '서울 강남구 테헤란로 1', detail: '3층' } });
  });

  it('전화번호 정리', () => {
    expect(normalizeConsultPhone('010 1234 5678')).toBe('01012345678');
    expect(normalizeConsultPhone('02-123-4567')).toBe('021234567');
    expect(normalizeConsultPhone('(031) 123-4567')).toBe('0311234567');
    expect(normalizeConsultPhone('')).toBeNull();
    expect(normalizeConsultPhone('010-12-34')).toBe(false);
    expect(normalizeConsultPhone('공일공')).toBe(false);
  });

  it('날짜 검사(윤년)', () => {
    expect(isValidLocalDate('2028-02-29')).toBe(true);
    expect(isValidLocalDate('2026-02-29')).toBe(false);
    expect(isValidLocalDate('2100-02-29')).toBe(false);
    expect(isValidLocalDate('2000-02-29')).toBe(true);
    expect(isValidLocalDate('2026-13-01')).toBe(false);
    expect(isValidLocalDate('2026-1-01')).toBe(false);
  });

  it('오전/오후 12시 변환과 표시', () => {
    expect(toTime24('am', 12, 0)).toBe('00:00');
    expect(toTime24('pm', 12, 30)).toBe('12:30');
    expect(toTime24('pm', 11, 55)).toBe('23:55');
    expect(toTime24('am', 13, 0)).toBeNull();
    expect(toTime24('xx', 1, 0)).toBeNull();
    expect(toTime24('am', 1, 60)).toBeNull();
    expect(formatTime12('00:00')).toBe('오전 12:00');
    expect(formatTime12('12:30')).toBe('오후 12:30');
    expect(formatTime12('23:05')).toBe('오후 11:05');
  });
});

describe('7단계', () => {
  it('bocare 상담현황 순서와 이름', () => {
    expect(CONSULT_STAGES.map((s) => CONSULT_STAGE_LABELS[s])).toEqual([
      '전화상담',
      '초회상담',
      '정보수집',
      '상품제안',
      '계약체결',
      '증권전달',
      '기타상담',
    ]);
  });
});

describe('접근 규칙', () => {
  const c = consult({ stage: 'phone', at: NOW, plannerUserId: 'p1' });
  const v = (role: ConsultationViewer['role'], userId: string, extra: Partial<ConsultationViewer> = {}): ConsultationViewer => ({
    tenantId: T1,
    userId,
    role,
    ...extra,
  });

  it('열람: 본인·대표·관리자·배정 보조만', () => {
    expect(canViewConsultation(v('planner', 'p1'), c)).toBe(true);
    expect(canViewConsultation(v('planner', 'p2'), c)).toBe(false);
    expect(canViewConsultation(v('owner', 'boss'), c)).toBe(true);
    expect(canViewConsultation(v('admin', 'adm'), c)).toBe(true);
    expect(canViewConsultation(v('assistant', 'a1', { assignedPlannerIds: ['p1'] }), c)).toBe(true);
    expect(canViewConsultation(v('assistant', 'a2', { assignedPlannerIds: ['p2'] }), c)).toBe(false);
    expect(canViewConsultation({ ...v('owner', 'boss'), tenantId: 'tenant-2' }, c)).toBe(false);
  });

  it('수정: 본인·배정 보조만(대표는 열람만)', () => {
    expect(canEditConsultation(v('planner', 'p1'), c)).toBe(true);
    expect(canEditConsultation(v('owner', 'boss'), c)).toBe(false);
    expect(canEditConsultation(v('assistant', 'a1', { assignedPlannerIds: ['p1'] }), c)).toBe(true);
    expect(canEditConsultation({ ...v('planner', 'p1'), tenantId: 'tenant-2' }, c)).toBe(false);
  });

  it('등록 대상 설계사와 목록 필터', () => {
    expect(registrablePlannerIds(v('planner', 'p1'))).toEqual(['p1']);
    expect(registrablePlannerIds(v('assistant', 'a1', { assignedPlannerIds: ['p1', 'p3'] }))).toEqual(['p1', 'p3']);
    const list = [c, consult({ stage: 'phone', at: NOW, plannerUserId: 'p2' })];
    expect(filterVisibleConsultations(v('planner', 'p2'), list).map((x) => x.plannerUserId)).toEqual(['p2']);
  });
});

describe('상태·집계', () => {
  const list: Consultation[] = [
    consult({ stage: 'phone', at: '2026-11-02T10:00', status: 'done', customerId: 'cu1' }),
    consult({ stage: 'first_meeting', at: '2026-11-05T15:00', status: 'done', customerId: 'cu1' }),
    consult({ stage: 'proposal', at: '2026-11-16T11:00', customerId: 'cu1' }), // 지난 예정
    consult({ stage: 'contract', at: '2026-11-25T10:00', customerId: 'cu1' }),
    consult({ stage: 'phone', at: '2026-11-17T14:00', customerId: null, customerName: '가망김', phone: '01099998888' }), // 지금 = 예정
    consult({ stage: 'info_gathering', at: '2026-11-10T09:00', status: 'canceled', customerId: 'cu2', customerName: '이영희' }),
    consult({ stage: 'other', at: '2026-11-11T09:00', status: 'done', customerId: 'cu3', customerName: '박철수' }),
    consult({ stage: 'policy_delivery', at: '2026-10-30T09:00', status: 'done', customerId: 'cu3', customerName: '박철수' }), // 기간 밖
  ];

  it('상태 판정: 시각이 지난 예정만 지난 예정', () => {
    expect(list.map((c) => consultationState(c, NOW))).toEqual([
      'done',
      'done',
      'overdue',
      'upcoming',
      'upcoming',
      'canceled',
      'done',
      'done',
    ]);
  });

  it('기간 7단계 집계: 취소 제외, 고객 수는 중복 없이', () => {
    const s = summarizeConsultations(list, { from: '2026-11-01', to: '2026-11-30' }, NOW);
    expect(s.stages.map((r) => [r.stage, r.scheduled, r.done])).toEqual([
      ['phone', 1, 1],
      ['first_meeting', 0, 1],
      ['info_gathering', 0, 0],
      ['proposal', 1, 0],
      ['contract', 1, 0],
      ['policy_delivery', 0, 0],
      ['other', 0, 1],
    ]);
    expect(s).toMatchObject({ customerCount: 3, scheduledCount: 3, overdueCount: 1, doneCount: 3, canceledCount: 1 });
  });

  it('기간을 비우면 전체', () => {
    expect(summarizeConsultations(list, {}, NOW).doneCount).toBe(4);
  });

  it('필터: 기간·단계·상태·이름·전화, 시각순', () => {
    const all = filterConsultations(list, {}, NOW);
    expect(all[0]?.at).toBe('2026-10-30T09:00');
    expect(filterConsultations(list, { state: 'overdue' }, NOW).map((c) => c.stage)).toEqual(['proposal']);
    expect(filterConsultations(list, { stage: 'phone', from: '2026-11-03' }, NOW)).toHaveLength(1);
    expect(filterConsultations(list, { query: '가망' }, NOW).map((c) => c.customerName)).toEqual(['가망김']);
    expect(filterConsultations(list, { query: '9999-8888' }, NOW).map((c) => c.customerName)).toEqual(['가망김']);
    expect(filterConsultations(list, { query: '99' }, NOW)).toHaveLength(0); // 숫자 3자리 미만은 이름 검색으로만
    expect(filterConsultations(list, { plannerUserId: 'p9' }, NOW)).toHaveLength(0);
  });

  it('고객별 진행: 가장 멀리 간 단계(기타 제외), 다음 예정, 정렬', () => {
    const p = customerProgress(list, NOW);
    expect(p.map((x) => x.customerName)).toEqual(['홍길동', '가망김', '박철수']);
    expect(p[0]).toMatchObject({
      customerId: 'cu1',
      furthestStage: 'first_meeting',
      overdueCount: 1,
      next: { stage: 'contract', at: '2026-11-25T10:00' },
      lastDone: { stage: 'first_meeting' },
    });
    expect(p[1]).toMatchObject({ customerId: null, furthestStage: null, next: { stage: 'phone' } });
    expect(p[2]).toMatchObject({ furthestStage: 'policy_delivery', lastDone: { stage: 'other' }, next: null });
    expect(p.find((x) => x.customerName === '이영희')).toBeUndefined(); // 취소만 있는 고객은 없음
  });

  it('가망 고객은 이름+전화로 구분', () => {
    const two = [
      consult({ stage: 'phone', at: NOW, customerId: null, customerName: '김민수', phone: '01011112222' }),
      consult({ stage: 'phone', at: NOW, customerId: null, customerName: '김민수', phone: '01033334444' }),
    ];
    expect(customerProgress(two, NOW)).toHaveLength(2);
    expect(summarizeConsultations(two, {}, NOW).customerCount).toBe(2);
  });
});

describe('시간 겹침·상태 변경', () => {
  const list = [
    consult({ stage: 'proposal', at: '2026-11-20T14:00' }),
    consult({ stage: 'proposal', at: '2026-11-20T15:00' }),
    consult({ stage: 'proposal', at: '2026-11-20T14:30', status: 'done' }),
    consult({ stage: 'proposal', at: '2026-11-20T14:10', plannerUserId: 'p2' }),
    consult({ stage: 'proposal', at: '2026-11-21T00:20' }),
  ];

  it('같은 설계사 예정 상담이 60분 안이면 겹침(경계 60분은 아님)', () => {
    expect(findTimeConflicts(list, { plannerUserId: 'p1', at: '2026-11-20T14:20' }).map((c) => c.at)).toEqual([
      '2026-11-20T14:00',
      '2026-11-20T15:00',
    ]);
    expect(findTimeConflicts(list, { plannerUserId: 'p1', at: '2026-11-20T16:00' })).toHaveLength(0);
    expect(findTimeConflicts(list, { plannerUserId: 'p1', at: '2026-11-20T23:50' }).map((c) => c.at)).toEqual([
      '2026-11-21T00:20',
    ]); // 자정 넘김
  });

  it('수정 중인 자기 자신은 빼고, 간격은 바꿀 수 있다', () => {
    const self = list[0] as Consultation;
    expect(findTimeConflicts(list, { plannerUserId: 'p1', at: self.at, excludeId: self.id })).toHaveLength(0);
    expect(findTimeConflicts(list, { plannerUserId: 'p1', at: '2026-11-20T13:00' }, 120)).toHaveLength(1); // 15:00 은 정확히 120분이라 제외
    expect(findTimeConflicts(list, { plannerUserId: 'p1', at: '2026-11-20T13:00' }, 121)).toHaveLength(2);
  });

  it('완료·취소 전이', () => {
    const c = consult({ stage: 'phone', at: NOW });
    expect(markConsultationDone(c).status).toBe('done');
    expect(cancelConsultation(c).status).toBe('canceled');
    expect(c.status).toBe('scheduled'); // 원본 그대로
    expect(() => markConsultationDone(cancelConsultation(c))).toThrow();
    expect(() => cancelConsultation(markConsultationDone(c))).toThrow();
  });
});
