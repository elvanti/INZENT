// 키 분실 오류 코드 → 화면 안내(FN-057). UI 비의존.
import { ApiError, apiErrorOf } from '../../../platform/api';
import { errorOf } from '../../../platform/api/errors';

const MAP: Record<string, string> = {
  key_loss_link_invalid: '링크가 만료됐거나 이미 사용됐습니다. 필요하면 다시 요청해 주세요.',
  key_loss_not_pending: '취소할 분실 선언이 없습니다(이미 취소됐거나 유예가 끝나 파기가 시작됐습니다).',
  no_active_keys: '선언할 키가 없거나 이미 분실 선언 중입니다.',
  mfa_required: '이 작업은 2단계 인증 확인이 필요합니다.',
  unauthorized: '세션이 끝났습니다. 다시 로그인(2단계 인증)한 뒤 취소하거나, 메일의 취소 링크를 써 주세요.',
};

export function keyLossError(e: unknown): { code: string; message: string } {
  const v = e instanceof ApiError ? apiErrorOf(e) : errorOf(e);
  return { code: v.code, message: MAP[v.code] ?? v.message };
}

/** 유예 중(loss_pending) 막히는 일. 서버가 423 keys_loss_pending으로 거부하는 요청의 공통 안내 */
export const LOSS_PENDING_BLOCKS = '유예 중에는 고객 민감 정보·파일 저장, 비대면 서명 링크 발급, 기기 추가가 막힙니다.';

export const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString('ko-KR') : '-');
