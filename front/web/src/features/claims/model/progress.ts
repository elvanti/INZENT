// 청구 목록(시안 08 청구 목록-01)의 줄 안내: 상태 배지 글자·색, 아래 줄(업권 · 보험사), 진행 상황 문구와 다음 할 일 단추.
// 단추는 창을 띄우지 않고 상세 화면의 그 구역으로 간다(시안 주석 '모달x. 상세페이지로 진입').
import { CLAIM_LINE_LABELS, type ClaimStatus, type ClaimTab, type InsuranceLine } from '@yuzu/shared';
import type { BadgeTone } from '@yuzu/ui';
import { faxResultShort } from '../../delivery';

/** 상세 화면에서 바로 펼칠 구역(`/claims/:id?open=`) */
export const CLAIM_VIEWS = ['insurers', 'attachments', 'parties', 'signing', 'pdf', 'delivery'] as const;
export type ClaimView = (typeof CLAIM_VIEWS)[number];

/** 목록 행(진행 상황 칸 포함). 생성 타입과 같은 모양 */
export interface ClaimProgressRow {
  id: string;
  status: ClaimStatus;
  line: InsuranceLine;
  insurerNames: string[];
  targetCount: number;
  attachmentCount: number;
  signExpiresAt: string | null;
  failedInsurerNames: string[];
  faxResultCode: number | null;
}

/** 시안의 탭 이름(공용 이름 '전송 실패'를 목록에서는 '실패'로 줄인다) */
export const LIST_TAB_LABELS: Record<ClaimTab, string> = {
  all: '전체',
  drafting: '작성 중',
  untact: '비대면 대기',
  failed: '실패',
  completed: '청구 완료',
};

/** 시안의 상태 배지 글자. 비대면 대기는 무엇을 기다리는지(서명) 적는다 */
export const LIST_STATUS_LABELS: Record<ClaimStatus, string> = {
  draft: '작성 중',
  awaiting_signature: '비대면 서명 대기',
  signed: '서명 완료',
  document_ready: '청구서 준비',
  sending: '전송 중',
  sent: '청구 완료',
  partially_failed: '일부 실패',
  failed: '실패',
  canceled: '취소',
};

export const LIST_STATUS_TONES: Record<ClaimStatus, BadgeTone> = {
  draft: 'brand-subtle',
  awaiting_signature: 'warning-muted',
  signed: 'brand-subtle',
  document_ready: 'brand-subtle',
  sending: 'brand-subtle',
  sent: 'success',
  partially_failed: 'danger-muted',
  failed: 'danger-muted',
  canceled: 'neutral',
};

/** '삼성화재', 'KB손해보험 외 1곳' */
export function namesText(names: string[]): string {
  return names.length <= 1 ? (names[0] ?? '') : `${names[0]} 외 ${names.length - 1}곳`;
}

/** 이름 아래 줄: '손해보험 · 삼성화재', 보험사가 없으면 '생명보험 · 보험사 고르기 전' */
export function claimSubLine(c: Pick<ClaimProgressRow, 'line' | 'insurerNames'>): string {
  return `${CLAIM_LINE_LABELS[c.line]} · ${c.insurerNames.length ? namesText(c.insurerNames) : '보험사 고르기 전'}`;
}

const pad = (n: number) => String(n).padStart(2, '0');
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** '오늘 09:12'·'어제 18:30'·'12.21 09:12' */
export function dayTimeLabel(iso: string, nowMs: number): string {
  const d = new Date(iso);
  const now = new Date(nowMs);
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay(d, now)) return `오늘 ${time}`;
  if (sameDay(d, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return `어제 ${time}`;
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${time}`;
}

/** 전송 실패 안내: 아는 팩스 결과면 그 이유, 아니면 '현대해상에 도착하지 않았어요'(모두 실패한 경우에만 이유를 쓴다) */
export function failureText(c: Pick<ClaimProgressRow, 'status' | 'failedInsurerNames' | 'faxResultCode'>): string {
  const reason = c.status === 'failed' ? faxResultShort(c.faxResultCode) : null;
  if (reason) return reason;
  return c.failedInsurerNames.length ? `${namesText(c.failedInsurerNames)}에 도착하지 않았어요` : '보내지 못했어요';
}

export interface ClaimProgress {
  text: string;
  /** danger: 빨강 굵게(실패·만료), warning: 주황 굵게(오늘 만료), muted: 흐리게(끝난 청구) */
  tone?: 'danger' | 'warning' | 'muted';
  action: { label: string; view: ClaimView | null };
}

/** 지금 상태에서 할 일. 작성 중이면 보험사 → 첨부 → 서명 순으로 빠진 것을 먼저 알린다 */
export function claimProgress(c: ClaimProgressRow, nowMs: number): ClaimProgress {
  switch (c.status) {
    case 'draft':
      if (c.targetCount === 0)
        return { text: '보험사를 골라 주세요', action: { label: '보험사 고르기', view: 'insurers' } };
      if (c.attachmentCount === 0)
        return { text: '첨부 서류가 필요해요', action: { label: '서류 추가하기', view: 'attachments' } };
      return { text: '서명을 받을 차례예요', action: { label: '서명 받기', view: 'signing' } };
    case 'awaiting_signature': {
      if (!c.signExpiresAt)
        return { text: '서명 링크를 보내 주세요', action: { label: '링크 보내기', view: 'signing' } };
      const at = new Date(c.signExpiresAt);
      const action = { label: '링크 다시 보내기', view: 'signing' as const };
      if (at.getTime() <= nowMs) return { text: '서명 링크가 만료됐어요', tone: 'danger', action };
      if (sameDay(at, new Date(nowMs)))
        return { text: `서명 링크 오늘 ${pad(at.getHours())}:${pad(at.getMinutes())} 만료`, tone: 'warning', action };
      return { text: `서명 링크 ${pad(at.getMonth() + 1)}.${pad(at.getDate())} 만료`, action };
    }
    case 'signed':
      return { text: '청구서를 만들 차례예요', action: { label: '청구서 만들기', view: 'pdf' } };
    case 'document_ready':
      return { text: '보험사에 보낼 차례예요', action: { label: '보내기', view: 'delivery' } };
    case 'sending':
      return { text: '보내는 중이에요', action: { label: '전송 보기', view: 'delivery' } };
    case 'partially_failed':
    case 'failed':
      return { text: failureText(c), tone: 'danger', action: { label: '다시 보내기', view: 'delivery' } };
    case 'sent':
      return { text: '청구를 마쳤어요', tone: 'muted', action: { label: '청구 보기', view: null } };
    case 'canceled':
      return { text: '취소한 청구예요', tone: 'muted', action: { label: '청구 보기', view: null } };
  }
}

/** 상세 화면 주소(펼칠 구역이 있으면 ?open=) */
export const claimHref = (id: string, view: ClaimView | null = null) =>
  view ? `/claims/${id}?open=${view}` : `/claims/${id}`;

// ───── 청구 상세(시안 08 청구 상세-03) ─────

/** 상세 주소의 ?open= 값 → 펼칠 구역(모르는 값은 무시) */
export function parseView(v: string | null): ClaimView | null {
  return v && (CLAIM_VIEWS as readonly string[]).includes(v) ? (v as ClaimView) : null;
}

/** ?open= 없이 들어왔을 때 펼칠 구역. 작성 중은 위 파란 카드가 할 일을 이끌어 아무것도 펼치지 않는다 */
export const DEFAULT_VIEW: Partial<Record<ClaimStatus, ClaimView>> = {
  awaiting_signature: 'signing',
  signed: 'pdf',
  document_ready: 'delivery',
  sending: 'delivery',
  sent: 'delivery',
  partially_failed: 'delivery',
  failed: 'delivery',
};

export interface ClaimTask {
  title: string;
  text: string;
  actions: { label: string; view: ClaimView }[];
}

/**
 * 파란 '지금 할 일' 카드. 작성 중 보험사 고르기는 카드 안 보험사 고르기가 따로 그린다.
 * 청구서가 준비되면 팩스로 보내기와 PDF로 받기 둘로 나눈다(시안 주석). 둘 다 보내기 구역의 보험사별 카드에서 한다.
 */
export function claimTask(
  c: ClaimProgressRow & { needsSignature: boolean; signMode: 'in_person' | 'untact' },
  nowMs: number,
): ClaimTask {
  const p = claimProgress(c, nowMs);
  switch (c.status) {
    case 'draft':
      if (c.attachmentCount === 0 && c.targetCount > 0)
        return {
          title: '첨부 서류를 올려 주세요',
          text: '진단서·영수증을 이 기기에서 암호화해 올려요',
          actions: [{ label: '서류 추가하기', view: 'attachments' }],
        };
      return c.needsSignature
        ? {
            title: '서명을 받아 주세요',
            text: c.signMode === 'untact' ? '고객에게 서명 링크를 보내요' : '고객이 이 기기 화면에 서명해요',
            actions: [{ label: '서명 화면 열기', view: 'signing' }],
          }
        : {
            title: '청구서를 만들 준비가 됐어요',
            text: '이 양식은 고객 서명이 필요 없어요',
            actions: [{ label: '문서 생성 화면 열기', view: 'signing' }],
          };
    case 'awaiting_signature':
      return {
        title: '고객 서명을 기다리고 있어요',
        text: p.text,
        actions: [{ label: p.action.label, view: 'signing' }],
      };
    case 'signed':
      return {
        title: '청구서를 만들어 주세요',
        text: '서명을 모두 받았어요',
        actions: [{ label: '청구서 만들기', view: 'pdf' }],
      };
    case 'document_ready':
      return {
        title: '청구서를 보내 주세요',
        text: '보험사에 팩스로 보내거나 PDF로 받아 직접 내요',
        actions: [
          { label: '팩스로 보내기', view: 'delivery' },
          { label: 'PDF로 받기', view: 'delivery' },
        ],
      };
    case 'sending':
      return {
        title: '보험사로 보내고 있어요',
        text: '팩스 결과가 오면 여기에 보여 드려요',
        actions: [{ label: '전송 보기', view: 'delivery' }],
      };
    case 'partially_failed':
    case 'failed':
      return {
        title: c.status === 'failed' ? '보내지 못했어요' : '보내지 못한 보험사가 있어요',
        text: p.text,
        actions: [{ label: '다시 보내기', view: 'delivery' }],
      };
    case 'sent':
      return {
        title: '청구를 마쳤어요',
        text: '보험금이 들어오면 메모에 지급액을 적어 두세요',
        actions: [{ label: '보낸 기록 보기', view: 'delivery' }],
      };
    case 'canceled':
      return { title: '취소한 청구예요', text: '다시 청구하려면 재청구로 새로 작성해 주세요', actions: [] };
  }
}

/** 오른쪽 '다음 단계' 카드(작성 중이 아닐 때). 작성 중은 서명 방식 고르기를 그린다 */
export function nextStepOf(status: ClaimStatus): { title: string; text: string } {
  switch (status) {
    case 'draft':
    case 'awaiting_signature':
      return { title: '다음 단계 · 청구서 만들기', text: '고객이 서명하면 청구서를 만들 수 있어요.' };
    case 'signed':
      return { title: '다음 단계 · 보내기', text: '청구서를 만들면 팩스로 보내거나 PDF로 받을 수 있어요.' };
    case 'document_ready':
    case 'sending':
    case 'partially_failed':
    case 'failed':
      return { title: '다음 단계 · 완료', text: '모든 보험사에 도착하면 청구가 끝나요.' };
    case 'sent':
      return { title: '다음 단계 · 지급 확인', text: '보험금이 들어오면 아래 메모에 지급액을 적어 두세요.' };
    case 'canceled':
      return { title: '청구를 취소했어요', text: '취소한 청구는 다시 보낼 수 없어요.' };
  }
}

export interface HistoryEvent {
  at: string;
  text: string;
}

/** 'MM.DD' */
export const monthDay = (iso: string) => {
  const d = new Date(iso);
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
};

/**
 * 기록 카드: 청구 만들기 · 첨부 올림(같은 날은 장수를 합친다) · 서명 · 고객이 링크를 열고 제출한 때. 새것이 먼저
 */
export function claimHistory(input: {
  createdAt: string;
  attachments: { createdAt: string; pageCount: number }[];
  signatures: { signedAt: string; who: string }[];
  links: { openedAt: string | null; submittedAt: string | null }[];
}): HistoryEvent[] {
  const events: HistoryEvent[] = [{ at: input.createdAt, text: '청구를 만들었어요' }];
  const byDay = new Map<string, { at: string; pages: number }>();
  for (const a of input.attachments) {
    const day = monthDay(a.createdAt);
    const cur = byDay.get(day);
    byDay.set(day, { at: cur && cur.at > a.createdAt ? cur.at : a.createdAt, pages: (cur?.pages ?? 0) + a.pageCount });
  }
  for (const { at, pages } of byDay.values()) events.push({ at, text: `첨부 서류 ${pages}장 올림` });
  for (const s of input.signatures) events.push({ at: s.signedAt, text: `${s.who} 서명 받음` });
  for (const l of input.links) {
    if (l.openedAt) events.push({ at: l.openedAt, text: '고객이 서명 링크를 열었어요' });
    if (l.submittedAt) events.push({ at: l.submittedAt, text: '고객이 서명을 보냈어요' });
  }
  return events.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}
