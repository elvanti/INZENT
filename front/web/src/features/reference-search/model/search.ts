import { errorOf } from '../../../platform/api/errors';

/** 서버와 같은 쪽 크기(back/api public-reference PAGE_SIZE) */
export const PAGE_SIZE = 20;

/** 서버가 받는 가장 큰 쪽 번호(back/api reference-search page.max) */
export const MAX_PAGE = 100;

/** 넘길 수 있는 쪽 수. 서버가 거절하는 쪽으로는 넘기지 않는다 */
export const pageCount = (total: number) => Math.min(MAX_PAGE, Math.max(1, Math.ceil(total / PAGE_SIZE)));

/** 검색 오류 문구. 5xx 는 서버가 code 를 가리므로 상태 번호로 나눈다(503 = 검색 자료를 아직 넣지 않음) */
export function searchErrorText(e: unknown): string {
  const { status, message } = errorOf(e);
  if (status === 503) return '검색 자료가 아직 준비되지 않았습니다. 관리자에게 문의해 주세요.';
  if (status === 429) return '검색이 너무 잦습니다. 잠시 후 다시 시도해 주세요.';
  return message;
}

export type DatasetName =
  'hospital' | 'pharmacy' | 'hospital_dept' | 'hira_detail' | 'disease' | 'drug_product' | 'drug_info';
type Status = { dataset: DatasetName; source: string };

/** 자료 폴더 이름의 기준월·일 → 'YYYY.MM'·'YYYY.MM.DD' (facility-2026-09, kcd-20260331) */
export function sourceDate(source: string): string | null {
  const m = /-(\d{4})-?(\d{2})(\d{2})?$/.exec(source);
  return m ? [m[1], m[2], m[3]].filter(Boolean).join('.') : null;
}

export const NOT_READY_TEXT = '검색 자료가 아직 다 들어가지 않았습니다. 관리자에게 문의해 주세요.';

/** 검색 자료 상태 문구: 원본 자료의 기준월·일. 아직 넣지 않은 자료가 있으면 그렇다고 알린다 */
export function dataStatusText(items: readonly Status[], datasets: readonly DatasetName[]): string | null {
  const mine = items.filter((i) => datasets.includes(i.dataset));
  if (mine.length < datasets.length) return NOT_READY_TEXT;
  const dates = [...new Set(mine.map((i) => sourceDate(i.source)).filter((d): d is string => d !== null))].sort();
  return dates.length ? `자료 기준: ${dates.join(' · ')} (심평원·식약처 공공데이터)` : null;
}
