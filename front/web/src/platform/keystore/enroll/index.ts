// 기기 추가(D-053 T1-3) 키스토어 공개 면. 암호 도우미는 ./crypto.ts, 재래핑 반복·재개는 ./rewrap.ts.
// 요청 복구(mfa_required·503 retry)는 platform/api/recovery.ts(검토 L5).
export {
  APPROVER_CHALLENGE_FIELD_TYPE,
  checkUnopenable,
  enrollThisDevice,
  fingerprintOf,
  localKeys,
  openApproverChallenge,
  openRevokeChallenge,
  openWitnessChallenge,
  REVOKE_CHALLENGE_FIELD_TYPE,
  rewrapForNewDevice,
  WITNESS_CHALLENGE_FIELD_TYPE,
  type ApproverChallenge,
  type EnrollRequestBody,
  type LocalKeys,
  type NewDeviceKey,
  type RewrapItem,
  type RewrapOut,
} from './crypto';
export {
  FingerprintMismatch,
  runRewrap,
  type RewrapPage,
  type RewrapPort,
  type RewrapProgress,
  type RewrapResult,
  type RewrapSubmitted,
} from './rewrap';
