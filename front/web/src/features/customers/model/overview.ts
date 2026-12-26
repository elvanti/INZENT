// 고객 목록(시안 08 고객 목록-03)의 조회 상태·다음 상담·할 일. 서버 개요(GET /v1/customers/overview)를 화면 글자로 바꾼다.
// '지금'은 인자로 받는다(테스트·화면이 같은 값을 쓰게).
import type { BadgeTone } from '@yuzu/ui';
import type { ListCustomerOverviewApiResponse } from '../../../platform/api/generated';

export type OverviewItem = ListCustomerOverviewApiResponse['items'][number];
export type LookupState = OverviewItem['lookup']['state'];
export type NextFilter = 'today' | 'week' | 'scheduled' | 'none';

export const LOOKUP_STATES: readonly LookupState[] = ['none', 'waiting', 'arrived', 'done'];
export const LOOKUP_LABELS: Record<LookupState, string> = {
  none: '링크 보내기 전',
  waiting: '인증 대기',
  arrived: '결과 도착',
  done: '조회 완료',
};
export const LOOKUP_TONES: Record<LookupState, BadgeTone> = {
  none: 'brand-subtle',
  waiting: 'warning',
  arrived: 'brand',
  done: 'neutral',
};
export const NEXT_FILTERS: readonly NextFilter[] = ['today', 'week', 'scheduled', 'none'];
export const NEXT_LABELS: Record<NextFilter, string> = {
  today: '오늘',
  week: '7일 안',
  scheduled: '예정 있음',
  none: '예정 없음',
};

const KST_MS = 9 * 3_600_000;
/** 한국 시간 'YYYY-MM-DDTHH:mm' */
const kst = (ms: number) => new Date(ms + KST_MS).toISOString().slice(0, 16);
const md = (local: string) => `${Number(local.slice(5, 7))}.${Number(local.slice(8, 10))}`;

/** 다음 상담 칸. 상담 시각은 한국 시간 'YYYY-MM-DDTHH:mm'(서버가 그대로 준다) */
export function nextConsultLabel(at: string | null, nowMs: number): { text: string; today: boolean } | null {
  if (!at) return null;
  const now = kst(nowMs);
  const time = at.slice(11, 16);
  if (at.slice(0, 10) === now.slice(0, 10)) return { text: `오늘 ${time}`, today: true };
  const date = at.slice(0, 4) === now.slice(0, 4) ? md(at) : `${at.slice(0, 4)}.${md(at)}`;
  return { text: `${date} ${time}`, today: false };
}

/** 만료 시각(ISO)을 '오늘 17:38'·'12.26 16:20'(한국 시간)으로 */
export function expiryLabel(iso: string, nowMs: number): string {
  const at = kst(Date.parse(iso));
  const time = at.slice(11, 16);
  return at.slice(0, 10) === kst(nowMs).slice(0, 10) ? `오늘 ${time}` : `${md(at)} ${time}`;
}

export type Todo = {
  text: string;
  /** warning: 기한이 있거나 실패한 일. muted: 남은 일 없음·기다리는 중 */
  tone?: 'warning' | 'muted';
  action: {
    label: string;
    to: string;
    /** 테두리·바탕 없는 글자 단추 */
    plain?: boolean;
    /** 파란 단추(오늘 만날 고객의 도착한 결과처럼 먼저 볼 일) */
    strong?: boolean;
  };
  /** 브라우저에서 푼 미청구·알릴의무 요약으로 바꿔 보일 수 있는 줄(결과 도착) */
  summary?: boolean;
};

/** 할 일 한 줄과 줄 끝 단추. 진행 중인 청구가 있으면 그것이 먼저, 없으면 미청구 조회 단계 */
export function todoOf(c: OverviewItem, nowMs: number): Todo {
  const cl = c.openClaim;
  if (cl) {
    const no = `#${cl.claimNo}`;
    const claim = `/claims/${cl.id}`;
    switch (cl.status) {
      case 'failed':
      case 'partially_failed':
        return { text: `${no} 전송에 실패했어요`, tone: 'warning', action: { label: '다시 보내기', to: claim } };
      case 'awaiting_signature':
        return cl.signExpiresAt
          ? {
              text: `${no} 서명 링크 ${expiryLabel(cl.signExpiresAt, nowMs)} 만료`,
              tone: 'warning',
              action: { label: '링크 다시 보내기', to: claim },
            }
          : { text: `${no} 서명 링크가 만료됐어요`, tone: 'warning', action: { label: '링크 다시 보내기', to: claim } };
      case 'document_ready':
        return { text: `${no} 보낼 차례예요`, action: { label: '청구서 보내기', to: claim } };
      case 'signed':
        return { text: `${no} 청구서를 만들 차례예요`, action: { label: '청구서 만들기', to: claim } };
      case 'draft':
        return cl.targetCount === 0
          ? { text: `${no} 보험사를 골라 주세요`, action: { label: '보험사 고르기', to: `${claim}/edit` } }
          : { text: `${no} 서명을 받을 차례예요`, action: { label: '서명 받기', to: claim } };
      default:
        return { text: `${no} 보내는 중이에요`, tone: 'muted', action: { label: '청구 보기', to: claim } };
    }
  }
  const detail = `/customers/${c.id}`;
  switch (c.lookup.state) {
    case 'arrived':
      return {
        text: '조회 결과를 확인해 주세요',
        summary: true,
        action: { label: '결과 보기', to: detail, strong: nextConsultLabel(c.nextConsultAt, nowMs)?.today === true },
      };
    case 'waiting':
      return c.lookup.expiresAt
        ? {
            text: `조회 링크 ${expiryLabel(c.lookup.expiresAt, nowMs)} 만료`,
            action: { label: '링크 다시 보내기', to: detail },
          }
        : { text: '고객 인증을 기다려요', tone: 'muted', action: { label: '링크 다시 보내기', to: detail } };
    case 'none':
      return { text: '조회 링크를 보내 주세요', action: { label: '링크 보내기', to: detail } };
    default:
      return { text: '남은 일이 없어요', tone: 'muted', action: { label: '상세 보기', to: detail, plain: true } };
  }
}

/** 이름 밑 한 줄: '1992.07.21 · 여성'(없는 것은 뺀다) */
export function subLine(c: Pick<OverviewItem, 'birthDate' | 'gender'>): string {
  const birth = c.birthDate ? c.birthDate.replaceAll('-', '.') : null;
  const gender = c.gender === 'M' ? '남성' : c.gender === 'F' ? '여성' : null;
  return [birth, gender].filter(Boolean).join(' · ');
}
