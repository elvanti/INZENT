// 키 분실 선언·취소 흐름(FN-057, N31 (a) B). UI 비의존. 모든 호출은 track:false(메일 링크 토큰이 store에 남지 않게).
// 선언 요청·세션 취소는 최근 TOTP가 필요하다(mfa_required → 호출자가 준 stepUp으로 재인증 뒤 다시, N25 B: 비밀번호로 대신하지 않는다).
import { withRecovery, type Recovery } from '../../platform/api/recovery';
import type { Flow } from '../../state/store';
import { keyLossApi } from './api';

/** 선언 링크 메일 요청(아직 선언되지 않음). 링크 만료 시각을 돌려준다 */
export function requestKeyLoss(rec: Recovery): Flow<{ expiresAt: string }> {
  return async (dispatch) =>
    withRecovery(
      () => dispatch(keyLossApi.endpoints.requestKeyLoss.initiate(undefined, { track: false })).unwrap(),
      rec,
    );
}

/** 유예 중 선언 취소(로그인 + 최근 TOTP) */
export function cancelKeyLoss(rec: Recovery): Flow<void> {
  return async (dispatch) => {
    await withRecovery(
      () => dispatch(keyLossApi.endpoints.cancelKeyLoss.initiate(undefined, { track: false })).unwrap(),
      rec,
    );
  };
}

/** 메일 선언 링크(로그인 불필요) */
export function declareKeyLossByToken(token: string): Flow<{ cooldownUntil: string }> {
  return async (dispatch) =>
    dispatch(keyLossApi.endpoints.declareKeyLoss.initiate({ body: { token } }, { track: false })).unwrap();
}

/** 메일 취소 링크(로그인 불필요) */
export function cancelKeyLossByToken(token: string): Flow<void> {
  return async (dispatch) => {
    await dispatch(keyLossApi.endpoints.cancelKeyLossByToken.initiate({ body: { token } }, { track: false })).unwrap();
  };
}
