import { errorOf } from '../../../platform/api/errors';

/** 서버와 같은 쪽 크기(back/api adapters/public-data PAGE_SIZE) */
export const PAGE_SIZE = 20;

export const pageCount = (total: number) => Math.max(1, Math.ceil(total / PAGE_SIZE));

/** 검색 오류 문구. 5xx 는 서버가 code 를 가리므로 상태 번호로 나눈다(503 = 인증키 미설정, 502 = 업체 연결 실패) */
export function searchErrorText(e: unknown): string {
  const { status, message } = errorOf(e);
  if (status === 503)
    return '검색 서비스가 아직 설정되지 않았습니다. 관리자에게 공공데이터포털 인증키 등록을 요청해 주세요.';
  if (status === 502) return '검색 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  if (status === 429) return '검색이 너무 잦습니다. 잠시 후 다시 시도해 주세요.';
  return message;
}
