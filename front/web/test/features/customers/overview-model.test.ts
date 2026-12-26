import { describe, expect, it } from 'vitest';
import {
  expiryLabel,
  nextConsultLabel,
  subLine,
  todoOf,
  type OverviewItem,
} from '../../../src/features/customers/model/overview';
import { relativeTime } from '../../../src/features/sales/model/time';

// 고객 목록(시안 08 고객 목록-03)의 다음 상담·할 일 글자. 지금 = 2026-11-18 19:00(한국)
const NOW = Date.parse('2026-11-18T10:00:00Z');
const row = (over: Partial<OverviewItem> = {}): OverviewItem => ({
  id: 'c1',
  name: '홍길동',
  phone: null,
  birthDate: '1992-07-21',
  gender: 'F',
  rrnMasked: '',
  ownerUserId: 'u1',
  updatedAt: '2026-11-18T00:00:00Z',
  lookup: { state: 'none', expiresAt: null, submittedAt: null },
  nextConsultAt: null,
  openClaim: null,
  ...over,
});
const claim = (status: string, over = {}) => ({ id: 'k1', claimNo: 12, status, targetCount: 1, signExpiresAt: null, ...over });

describe('다음 상담·만료 글자', () => {
  it('오늘이면 "오늘 HH:mm"(강조), 올해 다른 날은 "M.D HH:mm", 다른 해는 연도까지', () => {
    expect(nextConsultLabel('2026-11-18T21:00', NOW)).toEqual({ text: '오늘 21:00', today: true });
    expect(nextConsultLabel('2026-12-26T11:00', NOW)).toEqual({ text: '12.26 11:00', today: false });
    expect(nextConsultLabel('2027-01-05T09:30', NOW)).toEqual({ text: '2027.1.5 09:30', today: false });
    expect(nextConsultLabel(null, NOW)).toBeNull();
  });
  it('만료는 한국 날짜로 오늘이면 "오늘 HH:mm", 아니면 "M.D HH:mm"(시안 08, UTC 날짜가 달라도)', () => {
    expect(expiryLabel('2026-11-18T14:30:00Z', NOW)).toBe('오늘 23:30');
    expect(expiryLabel('2026-11-18T15:30:00Z', NOW)).toBe('11.19 00:30');
    expect(expiryLabel('2026-11-21T03:00:00Z', NOW)).toBe('11.21 12:00');
  });
  it('오늘 상담 카드의 남은 시간', () => {
    expect(relativeTime('2026-11-18T19:20', '2026-11-18T19:00')).toBe('20분 뒤');
    expect(relativeTime('2026-11-18T21:30', '2026-11-18T19:00')).toBe('2시간 30분 뒤');
    expect(relativeTime('2026-11-18T22:50', '2026-11-18T19:00')).toBe('3시간 50분 뒤');
    expect(relativeTime('2026-11-19T01:00', '2026-11-18T19:00')).toBe('6시간 뒤');
    expect(relativeTime('2026-11-18T18:30', '2026-11-18T19:00')).toBe('30분 전');
    expect(relativeTime('2026-11-18T19:00', '2026-11-18T19:00')).toBe('지금');
  });
});

describe('할 일', () => {
  it('진행 중인 청구가 미청구 조회 단계보다 먼저다', () => {
    const t = todoOf(row({ lookup: { state: 'arrived', expiresAt: null, submittedAt: 'x' }, openClaim: claim('failed') }), NOW);
    expect(t).toEqual({ text: '#12 전송에 실패했어요', tone: 'warning', action: { label: '다시 보내기', to: '/claims/k1' } });
  });
  it('청구 상태마다 다음 할 일과 단추', () => {
    const of = (status: string, over = {}) => todoOf(row({ openClaim: claim(status, over) }), NOW);
    expect(of('awaiting_signature', { signExpiresAt: '2026-11-19T01:00:00Z' })).toMatchObject({
      text: '#12 서명 링크 11.19 10:00 만료',
      tone: 'warning',
    });
    expect(of('awaiting_signature').text).toBe('#12 서명 링크가 만료됐어요');
    expect(of('document_ready').action.label).toBe('청구서 보내기');
    expect(of('signed').text).toBe('#12 청구서를 만들 차례예요');
    expect(of('draft', { targetCount: 0 })).toMatchObject({ text: '#12 보험사를 골라 주세요', action: { to: '/claims/k1/edit' } });
    expect(of('draft').text).toBe('#12 서명을 받을 차례예요');
    expect(of('sending')).toMatchObject({ text: '#12 보내는 중이에요', tone: 'muted' });
  });
  it('청구가 없으면 미청구 조회 단계', () => {
    const of = (lookup: OverviewItem['lookup']) => todoOf(row({ lookup }), NOW);
    expect(of({ state: 'none', expiresAt: null, submittedAt: null })).toMatchObject({ action: { label: '링크 보내기', to: '/customers/c1' } });
    // 조회 링크 만료는 경고가 아니다(시안 08: 검은 글자). 서명 링크 만료만 주황
    const waiting = of({ state: 'waiting', expiresAt: '2026-11-18T12:00:00Z', submittedAt: null });
    expect(waiting).toMatchObject({ text: '조회 링크 오늘 21:00 만료', action: { label: '링크 다시 보내기' } });
    expect(waiting.tone).toBeUndefined();
    // 결과 도착: 브라우저에서 푼 요약으로 바꿔 보일 줄. 오늘 만나는 고객이면 단추를 파랗게
    expect(of({ state: 'arrived', expiresAt: null, submittedAt: 'x' })).toMatchObject({
      text: '조회 결과를 확인해 주세요',
      summary: true,
      action: { label: '결과 보기', strong: false },
    });
    expect(
      todoOf(row({ lookup: { state: 'arrived', expiresAt: null, submittedAt: 'x' }, nextConsultAt: '2026-11-18T21:00' }), NOW)
        .action.strong,
    ).toBe(true);
    expect(of({ state: 'done', expiresAt: null, submittedAt: 'x' })).toEqual({
      text: '남은 일이 없어요',
      tone: 'muted',
      action: { label: '상세 보기', to: '/customers/c1', plain: true },
    });
  });
  it('이름 밑 줄은 있는 것만', () => {
    expect(subLine(row())).toBe('1992.07.21 · 여성');
    expect(subLine(row({ birthDate: null, gender: null }))).toBe('');
  });
});
