import { describe, expect, it } from 'vitest';
import {
  claimHistory,
  claimHref,
  claimProgress,
  claimSubLine,
  claimTask,
  dayTimeLabel,
  nextStepOf,
  parseView,
  type ClaimProgressRow,
} from '../src/features/claims/model/progress';

// 시안 08 청구 목록-01의 진행 상황 문구·다음 할 일
const row = (over: Partial<ClaimProgressRow> = {}): ClaimProgressRow => ({
  id: 'c',
  status: 'draft',
  line: 'non_life',
  insurerNames: ['가나'],
  targetCount: 1,
  attachmentCount: 1,
  signExpiresAt: null,
  failedInsurerNames: [],
  faxResultCode: null,
  ...over,
});
const now = new Date(2026, 11, 26, 9, 0).getTime();
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).toISOString();

describe('청구 목록 진행 상황', () => {
  it('작성 중: 보험사 → 첨부 → 서명 순으로 빠진 것을 먼저', () => {
    expect(claimProgress(row({ targetCount: 0, attachmentCount: 0 }), now)).toMatchObject({
      text: '보험사를 골라 주세요',
      action: { label: '보험사 고르기', view: 'insurers' },
    });
    expect(claimProgress(row({ attachmentCount: 0 }), now).action.view).toBe('attachments');
    expect(claimProgress(row(), now).action).toEqual({ label: '서명 받기', view: 'signing' });
  });

  it('비대면 서명 대기: 날짜 만료, 오늘 만료는 주황, 지난 링크는 빨강', () => {
    const s = (signExpiresAt: string | null) => claimProgress(row({ status: 'awaiting_signature', signExpiresAt }), now);
    expect(s(at(27, 12))).toEqual({ text: '서명 링크 12.27 만료', action: { label: '링크 다시 보내기', view: 'signing' } });
    expect(s(at(26, 17, 38))).toMatchObject({ text: '서명 링크 오늘 17:38 만료', tone: 'warning' });
    expect(s(at(26, 8))).toMatchObject({ text: '서명 링크가 만료됐어요', tone: 'danger' });
    expect(s(null).action).toEqual({ label: '링크 보내기', view: 'signing' });
  });

  it('실패: 모두 실패면 팩스 이유, 일부 실패·모르는 코드는 보험사 이름', () => {
    expect(claimProgress(row({ status: 'failed', failedInsurerNames: ['가나'], faxResultCode: 505 }), now)).toMatchObject({
      text: '팩스가 응답하지 않았어요',
      tone: 'danger',
      action: { label: '다시 보내기', view: 'delivery' },
    });
    expect(claimProgress(row({ status: 'failed', failedInsurerNames: ['가나', '다라'], faxResultCode: 999 }), now).text).toBe(
      '가나 외 1곳에 도착하지 않았어요',
    );
    expect(claimProgress(row({ status: 'partially_failed', failedInsurerNames: ['현대해상'], faxResultCode: 505 }), now).text).toBe(
      '현대해상에 도착하지 않았어요',
    );
  });

  it('아래 줄·주소·시각 표기', () => {
    expect(claimSubLine({ line: 'life', insurerNames: [] })).toBe('생명보험 · 보험사 고르기 전');
    expect(claimSubLine({ line: 'non_life', insurerNames: ['KB손해보험', '가나'] })).toBe('손해보험 · KB손해보험 외 1곳');
    expect(claimHref('c', 'pdf')).toBe('/claims/c?open=pdf');
    expect(claimHref('c')).toBe('/claims/c');
    expect(dayTimeLabel(at(26, 9, 12), now)).toBe('오늘 09:12');
    expect(dayTimeLabel(at(25, 18, 30), now)).toBe('어제 18:30');
    expect(dayTimeLabel(at(21, 7, 5), now)).toBe('12.21 07:05');
  });
});

// 시안 08 청구 상세-03: 파란 '지금 할 일'·다음 단계·기록
describe('청구 상세 할 일', () => {
  const task = (over: Partial<ClaimProgressRow> = {}, extra = {}) =>
    claimTask({ ...row(over), needsSignature: true, signMode: 'in_person', ...extra }, now);

  it('작성 중: 첨부가 없으면 서류부터, 있으면 서명 방식에 맞춰 서명, 서명 없는 양식은 문서 생성', () => {
    expect(task({ attachmentCount: 0 })).toEqual({
      title: '첨부 서류를 올려 주세요',
      text: '진단서·영수증을 이 기기에서 암호화해 올려요',
      actions: [{ label: '서류 추가하기', view: 'attachments' }],
    });
    expect(task()).toMatchObject({ title: '서명을 받아 주세요', text: '고객이 이 기기 화면에 서명해요' });
    expect(task({}, { signMode: 'untact' }).text).toBe('고객에게 서명 링크를 보내요');
    expect(task({}, { needsSignature: false }).actions).toEqual([{ label: '문서 생성 화면 열기', view: 'signing' }]);
  });

  it('청구서가 준비되면 팩스로 보내기와 PDF로 받기 둘로 나눈다(시안 주석), 실패는 이유와 다시 보내기', () => {
    expect(task({ status: 'document_ready' }).actions.map((a) => a.label)).toEqual(['팩스로 보내기', 'PDF로 받기']);
    expect(task({ status: 'failed', failedInsurerNames: ['현대해상'] })).toEqual({
      title: '보내지 못했어요',
      text: '현대해상에 도착하지 않았어요',
      actions: [{ label: '다시 보내기', view: 'delivery' }],
    });
    expect(task({ status: 'awaiting_signature', signExpiresAt: at(26, 18) }).text).toBe('서명 링크 오늘 18:00 만료');
    expect(task({ status: 'canceled' }).actions).toEqual([]);
    expect(nextStepOf('signed').title).toBe('다음 단계 · 보내기');
  });

  it('주소의 ?open= 은 아는 구역만 받는다', () => {
    expect(parseView('parties')).toBe('parties');
    expect(parseView('nope')).toBeNull();
    expect(parseView(null)).toBeNull();
  });

  it('기록: 같은 날 올린 첨부는 장수를 합치고 새것이 먼저', () => {
    const h = claimHistory({
      createdAt: at(18, 9),
      attachments: [
        { createdAt: at(20, 10), pageCount: 1 },
        { createdAt: at(20, 11), pageCount: 2 },
        { createdAt: at(19, 9), pageCount: 1 },
      ],
      signatures: [{ signedAt: at(21, 9), who: '피보험자 홍길동' }],
      links: [{ openedAt: at(22, 8), submittedAt: null }],
    });
    expect(h.map((e) => e.text)).toEqual([
      '고객이 서명 링크를 열었어요',
      '피보험자 홍길동 서명 받음',
      '첨부 서류 3장 올림',
      '첨부 서류 1장 올림',
      '청구를 만들었어요',
    ]);
    expect(h[2]!.at).toBe(at(20, 11));
  });
});
