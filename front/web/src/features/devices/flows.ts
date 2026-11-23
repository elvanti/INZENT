// 기기 추가·폐기 흐름(D-053 T1-3, FN-056). redux-thunk로 store의 dispatch·getState를 쓰는 UI 비의존 함수.
// - 등록 코드·소지 증명 challenge·증명·재래핑본은 mutation track:false로만 보낸다(state.api.mutations에 남지 않음).
//   challenge는 받은 즉시 platform/keystore/enroll이 열어 증명 문자열만 돌려주고, 평문 DEK·CryptoKey는 그 모듈 밖으로 나오지 않는다(G5).
// - 재래핑 목록은 subscribe:false + 민감 keepUnusedDataFor: 0(sensitive.ts)이라 캐시에 남지 않는다.
// - mfa_required(최근 MFA 5분 경과)는 호출자가 준 stepUp으로 재인증 뒤 같은 요청을 다시, 503 retry는 잠깐 뒤 다시 보낸다(withRecovery).
// - 요청 측 키(검토 M1): 새 키는 키스토어 대기 행에만 저장하고, 서버가 활성화를 확인한 뒤에만 사용 중 키 슬롯으로 올린다.
//   요청 직전에는 이 브라우저의 사용 중 키가 서버에서 active인지 다시 확인하고, active이거나 확인 자체가 실패하면 요청하지 않는다(fail-closed).
// - 승인 측 지문 고정(검토 M2): confirm에 성공하면 확인한 새 기기 id·지문(공개값)을 키스토어에 등록별로 남겨 재개 때 자동 대조한다.
// - 승인 기기 소지 증명 c(T1-4 M2): confirm 뒤 재래핑 조회·제출·활성화에도 x-approver-proof 헤더로 다시 낸다. c는 화면 메모리에만 두고,
//   재개할 때는 재봉인 GET(getEnrollmentChallenge)을 이 기기 키로 다시 연다(c는 결정적이라 같은 값).
// - 승인 기기가 열 수 없는 DEK(N1, D-055): 사람이 확인하면 skipUnrecoverable로 '복구 불가' 표식 + 재입력 대상(이 등록에서만), 다시 재래핑을 돌려
//   활성화한다. 다른 기기에 래핑본이 있으면 그 기기가 증인(loadWitness·reportUnopenable)으로 확인한 뒤 다시 시도한다.
//   증인이 열 수 있는 키는 증인 화면에서 사람이 새 기기 지문을 대조한 뒤 새 기기로 옮긴다(moveOpenableKeys, D053-M3a — 교차 쓰레기 교착 해소).
// - active 기기 폐기(T1-4 H1): 이 세션 기기(남는 기기)가 폐기 challenge를 열어 proof·issuedAt을 함께 보낸다. '이 기기' 자신은 폐기 불가.
import { authApi } from '../../platform/api';
import type { VerifyDeviceEnrollmentCodeApiResponse } from '../../platform/api/generated';
import { withRecovery, type Recovery } from '../../platform/api/recovery';
import { keystore, type ApprovalRecord } from '../../platform/keystore';
import {
  checkUnopenable,
  enrollThisDevice,
  FingerprintMismatch,
  fingerprintOf,
  localKeys,
  openApproverChallenge,
  openRevokeChallenge,
  openWitnessChallenge,
  rewrapForNewDevice,
  runRewrap,
  type NewDeviceKey,
  type RewrapPort,
  type RewrapProgress,
  type RewrapResult,
} from '../../platform/keystore/enroll';
import { selectSession, sessionActions } from '../../state/sessionSlice';
import type { Flow, RootState } from '../../state/store';
import { devicesApi } from './api';
import { describeError } from './model/describe';

/** 재래핑 한 페이지 크기(서버 1..500, 제출도 500개까지) */
export const REWRAP_PAGE = 100;

const userIdOf = (s: RootState) => {
  const me = selectSession(s).me;
  if (!me) throw new Error('로그인이 필요합니다.');
  return me.user.id;
};

export type DevicePlatform = 'browser' | 'pwa' | 'ios_webview' | 'android_webview';

export interface EnrollmentTicket {
  enrollmentId: string;
  deviceId: string;
  /** 6자리 코드: 화면 상태(메모리)에만 둔다 */
  code: string;
  fingerprint: string;
  expiresAt: string;
}

export interface LocalDeviceState {
  /** 사용 중 키 슬롯과 그 서버 상태(서버에 없으면 null) */
  main: { deviceId: string; status: string | null } | null;
  /** 기기 추가 대기 키와 그 서버 상태 */
  pending: {
    deviceId: string;
    enrollmentId: string;
    expiresAt: string;
    fingerprint: string;
    status: string | null;
  } | null;
}

/** 이 브라우저의 키(사용 중 슬롯·대기 행)와 서버 상태. 서버 목록을 못 받으면 오류(호출자는 요청 폼을 열지 않는다) */
export function localDeviceStatus(): Flow<LocalDeviceState> {
  return async (dispatch, getState) => {
    const local = await localKeys(userIdOf(getState()));
    if (!local.main && !local.pending) return { main: null, pending: null };
    const list = await dispatch(
      devicesApi.endpoints.listDevices.initiate(undefined, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const status = (id: string) => list.items.find((d) => d.id === id)?.status ?? null;
    return {
      main: local.main ? { ...local.main, status: status(local.main.deviceId) } : null,
      pending: local.pending ? { ...local.pending, status: status(local.pending.deviceId) } : null,
    };
  };
}

export const ACTIVE_KEY_HERE =
  '이 브라우저에는 이미 사용 중인 기기 키가 있습니다. 새로 요청하지 말고 이 기기를 연결해 주세요(다시 로그인하면 연결됩니다).';

/**
 * 새 기기(요청 측): 사용 중 키가 서버에서 active가 아님을 다시 확인 → 새 키쌍 → pending 등록·코드 → 대기 행에 저장.
 * 확인이 실패하면 그대로 던진다(요청하지 않음). 사용 중 키 슬롯은 어떤 경우에도 여기서 바뀌지 않는다.
 */
export function requestEnrollment(input: { label?: string; platform: DevicePlatform }): Flow<EnrollmentTicket> {
  return async (dispatch, getState) => {
    const st = await dispatch(localDeviceStatus());
    if (st.main?.status === 'active') throw new Error(ACTIVE_KEY_HERE);
    // 대기 키가 방금 승인됐다(경합): 새 요청으로 대기 행을 덮지 않고 연결하게 한다
    if (st.pending?.status === 'active')
      throw new Error('이 기기의 요청이 방금 승인되었습니다. 화면을 다시 열어 연결해 주세요.');
    return enrollThisDevice(userIdOf(getState()), (pub) =>
      dispatch(
        devicesApi.endpoints.requestDeviceEnrollment.initiate(
          { body: { ...pub, platform: input.platform, ...(input.label ? { label: input.label.slice(0, 50) } : {}) } },
          { track: false },
        ),
      ).unwrap(),
    );
  };
}

/** 새 기기: 대기 키가 서버에서 active가 되면 사용 중 키 슬롯으로 올리고(옛 키가 active면 거부) 이 세션에 연결한다 */
export function activatePendingDevice(deviceId: string): Flow<void> {
  return async (dispatch, getState) => {
    const userId = userIdOf(getState());
    const st = await dispatch(localDeviceStatus());
    if (!st.pending || st.pending.deviceId !== deviceId || st.pending.status !== 'active')
      throw new Error('승인된 대기 키를 찾지 못했습니다. 화면을 다시 열어 주세요.');
    if (st.main?.status === 'active') throw new Error(ACTIVE_KEY_HERE);
    await keystore.promotePending(userId, deviceId, st.main?.deviceId ?? null);
    await dispatch(linkEnrolledDevice(deviceId));
  };
}

/** 새 기기: 끝난 등록(취소·만료·잠김)의 대기 키 정리. 만료된 pending 기기는 서버에서도 폐기한다(실패해도 대기 행은 지운다) */
export function discardPendingDevice(deviceId: string, opts: { revokeOnServer: boolean }): Flow<void> {
  return async (dispatch, getState) => {
    const userId = userIdOf(getState());
    if (opts.revokeOnServer)
      await dispatch(
        devicesApi.endpoints.revokeDevice.initiate(
          { id: deviceId, body: { reason: 'user_revoked' } },
          { track: false },
        ),
      )
        .unwrap()
        .catch(() => undefined);
    await keystore.forgetPending(userId, deviceId);
  };
}

/** 새 기기 화면의 상태 확인 주기(ms). 테스트에서 줄인다 */
export const enrollPoll = { ms: 3000 };

/** 새 기기: 내 등록 요청의 상태·진행(코드·키 없음) */
export function enrollmentStatus(
  enrollmentId: string,
): Flow<{ status: string; rewrapTotal: number | null; rewrapDone: number }> {
  return async (dispatch) =>
    dispatch(
      devicesApi.endpoints.getDeviceEnrollment.initiate({ id: enrollmentId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
}

/** 이 세션에 기기 연결(dev가 든 새 access). 사용 중 키 슬롯의 기기만 쓴다 */
export function linkEnrolledDevice(deviceId: string): Flow<void> {
  return async (dispatch, getState) => {
    const token = selectSession(getState()).accessToken;
    if (!token) throw new Error('로그인이 필요합니다.');
    const t = (await authApi.useDevice(token, deviceId)).accessToken;
    dispatch(sessionActions.setSession({ accessToken: t, me: await authApi.me(t) }));
  };
}

export interface VerifiedEnrollment {
  enrollmentId: string;
  newDevice: Omit<VerifyDeviceEnrollmentCodeApiResponse['newDevice'], 'fingerprint'> & { fingerprint: string };
  /** 소지 증명(연 challenge). confirm까지 화면 메모리에만 둔다 */
  proof: string;
}

/** 승인 기기: 코드 대조 → challenge를 이 기기 키로 열어 증명 생성. 지문은 서버 값이 아니라 공개키로 다시 계산한 값을 쓴다 */
export function verifyEnrollmentCode(code: string, rec: Recovery): Flow<VerifiedEnrollment> {
  return async (dispatch, getState) => {
    const userId = userIdOf(getState());
    const r = await withRecovery(
      () =>
        dispatch(
          devicesApi.endpoints.verifyDeviceEnrollmentCode.initiate({ body: { code } }, { track: false }),
        ).unwrap(),
      rec,
    );
    const proof = await openApproverChallenge(userId, r.enrollmentId, r.approverChallenge);
    const fingerprint = await fingerprintOf(r.newDevice.publicKey);
    if (fingerprint !== r.newDevice.fingerprint.toLowerCase())
      throw new Error(
        '서버가 보낸 새 기기 지문이 공개키와 맞지 않습니다. 승인하지 말고 새 기기에서 다시 요청해 주세요.',
      );
    return { enrollmentId: r.enrollmentId, newDevice: { ...r.newDevice, fingerprint }, proof };
  };
}

/** 승인 기기: 사람이 지문을 대조한 뒤 확인(증명 동봉) → 재래핑 단계. 확인한 새 기기 id·지문을 등록별로 남긴다(재개 자동 대조) */
export function confirmEnrollment(
  enrollmentId: string,
  newDevice: { id: string; fingerprint: string },
  proof: string,
  rec: Recovery,
): Flow<{ rewrapTotal: number }> {
  return async (dispatch, getState) => {
    const r = await withRecovery(
      () =>
        dispatch(
          devicesApi.endpoints.confirmDeviceEnrollment.initiate(
            { id: enrollmentId, body: { fingerprint: newDevice.fingerprint, approverProof: proof } },
            { track: false },
          ),
        ).unwrap(),
      rec,
    );
    await keystore.saveApproval(userIdOf(getState()), {
      enrollmentId,
      newDeviceId: newDevice.id,
      fingerprint: newDevice.fingerprint,
    });
    return r;
  };
}

const listPage = (id: string, proof: string, after: string | undefined, limit: number) =>
  devicesApi.endpoints.listEnrollmentRewrap.initiate(
    { id, after, limit, 'x-approver-proof': proof },
    { subscribe: false, forceRefetch: true },
  );

/** 승인 기기: 재래핑 한 바퀴(누락 목록부터, 재개 가능). 결과가 complete면 activateEnrollment를 부른다 */
export function rewrapEnrollment(
  enrollmentId: string,
  expected: { deviceId: string; fingerprint: string },
  opts: {
    /** 승인 기기 소지 증명 c(confirm 때 연 값 또는 재봉인으로 다시 연 값) */
    proof: string;
    resumed: boolean;
    /** 처음 진행일 때 confirm 응답의 rewrapTotal(S3 이상 신호 판정) */
    expectedTotal?: number;
    recovery: Recovery;
    onProgress?: (p: RewrapProgress) => void;
    signal?: AbortSignal;
  },
): Flow<RewrapResult> {
  return async (dispatch, getState) => {
    const port: RewrapPort = {
      ...opts.recovery,
      listPage: (after) => dispatch(listPage(enrollmentId, opts.proof, after, REWRAP_PAGE)).unwrap(),
      submit: (wraps) =>
        dispatch(
          devicesApi.endpoints.submitEnrollmentRewrap.initiate(
            { id: enrollmentId, 'x-approver-proof': opts.proof, body: { wraps } },
            { track: false },
          ),
        ).unwrap(),
    };
    return runRewrap(userIdOf(getState()), expected, port, {
      resumed: opts.resumed,
      expectedTotal: opts.expectedTotal,
      onProgress: opts.onProgress,
      signal: opts.signal,
    });
  };
}

export interface SkipResult {
  /** 이번에 건너뛴(복구 불가 표식) 수 */
  done: number;
  /** 그 사이 다른 기기(증인)가 새 기기로 옮겨 건너뛸 필요가 없어진 수(409 already_rewrapped, D053-M3a) */
  moved: number;
  /** 다른 기기에 래핑본이 있어 건너뛰지 못한 DEK(409 other_device_can_open). 그 기기의 증인 확인 뒤 다시 시도한다 */
  blocked: string[];
  reentries: number;
  /** 진행 중 비-draft 청구라 재입력 표시를 보류한 필드 수 */
  deferred: number;
}

/**
 * 승인 기기: 이 기기로 풀 수 없는 DEK(N1)를 사람이 확인한 뒤 '복구 불가' 표식 + 재입력 대상으로(D-055, 이 등록에서만). 하나씩 보낸다(서버 멱등).
 * 다른 기기가 열 수 있을 수 있는 DEK(409 other_device_can_open)는 blocked로 모으고 나머지는 계속 보낸다 — 모든 DEK의 '열 수 없음' 알림이
 * 남아야 다른 기기가 한 번에 증인 확인을 할 수 있다. 그 밖의 오류는 던진다. 증명은 헤더로만, track:false
 */
export function skipUnrecoverable(
  enrollmentId: string,
  dataKeyIds: string[],
  proof: string,
  rec: Recovery,
): Flow<SkipResult> {
  return async (dispatch) => {
    const out: SkipResult = { done: 0, moved: 0, blocked: [], reentries: 0, deferred: 0 };
    for (const dataKeyId of dataKeyIds) {
      try {
        const r = await withRecovery(
          () =>
            dispatch(
              devicesApi.endpoints.skipUnrecoverableDataKey.initiate(
                { id: enrollmentId, 'x-approver-proof': proof, body: { dataKeyId } },
                { track: false },
              ),
            ).unwrap(),
          rec,
        );
        out.done++;
        out.reentries += r.reentries;
        out.deferred += r.reentriesDeferred;
      } catch (e) {
        const code = describeError(e).code;
        if (code === 'already_rewrapped') out.moved++;
        else if (code === 'other_device_can_open') out.blocked.push(dataKeyId);
        else throw e;
      }
    }
    return out;
  };
}

export interface WitnessCheck {
  enrollmentId: string;
  /** 증인 소지 증명 c(화면 메모리에만) */
  proof: string;
  /** 이 기기로도 열 수 없는 DEK(알릴 대상) */
  unopenable: string[];
  /** 이 기기로 열 수 있는 DEK(알리지 않는다 — 사람이 지문을 대조한 뒤 새 기기로 옮긴다, D053-M3a) */
  openable: string[];
  /** 서버가 준 새 기기. fingerprint는 공개키로 다시 계산한 값(서버 값과 다르면 loadWitness가 중단) */
  newDevice: NewDeviceKey & { fingerprint: string; platform: string; label: string | null };
}

const SERVER_FP_MISMATCH =
  '서버가 보낸 새 기기 지문이 공개키와 맞지 않습니다. 키를 옮기지 말고 승인 중인 기기에서 등록을 취소해 주세요.';

/**
 * 증인 기기(D-055): 열린 등록에서 승인 기기가 열 수 없다고 한 DEK를 이 기기 키로 열어 본다. 확인할 것이 없으면 null.
 * challenge·래핑본은 sensitive keepUnusedDataFor 0 + subscribe:false로 캐시에 남지 않는다
 */
export function loadWitness(rec: Recovery): Flow<WitnessCheck | null> {
  return async (dispatch, getState) => {
    const userId = userIdOf(getState());
    let w;
    try {
      w = await withRecovery(
        () =>
          dispatch(
            devicesApi.endpoints.getEnrollmentWitness.initiate(undefined, { subscribe: false, forceRefetch: true }),
          ).unwrap(),
        rec,
      );
    } catch (e) {
      if (describeError(e).code === 'not_found') return null;
      throw e;
    }
    // 증인 c는 scope = 등록 id, 필드 253으로 봉인된다(승인 challenge 255와 문맥·라벨 모두 분리)
    const proof = await openWitnessChallenge(userId, w.enrollmentId, w.challenge);
    const fingerprint = await fingerprintOf(w.newDevice.publicKey);
    if (fingerprint !== w.newDevice.fingerprint.toLowerCase()) throw new Error(SERVER_FP_MISMATCH);
    const { unopenable, openable } = await checkUnopenable(userId, w.items);
    const { id, alg, publicKey, platform, label } = w.newDevice;
    return {
      enrollmentId: w.enrollmentId,
      proof,
      unopenable,
      openable,
      newDevice: { id, alg, publicKey, platform, label, fingerprint },
    };
  };
}

export interface MoveResult {
  /** 이번에 새 기기로 옮긴 수 */
  moved: number;
  /** 새 기기 래핑본이 이미 있어 바꾸지 않은 수(재시도·재개) */
  skipped: number;
}

/**
 * 증인 기기(D053-M3a): 이 기기로 열 수 있는 키를 새 기기 공개키로 재래핑해 낸다. confirmed = 사람이 새 기기 화면과 대조한 새 기기(id·지문).
 * 목록을 매번 다시 받아(옮긴 키는 서버 목록에서 빠짐 = 재개) 새 기기 id·공개키 지문이 대조한 값과 같은지 다시 보고(다르면 FingerprintMismatch,
 * 서버 공개키 바꿔치기), 100개씩 낸다. 증명·래핑본은 track:false로만 보내고 store에 남지 않는다. 확인할 키가 없어지면(404) 끝
 */
export function moveOpenableKeys(
  enrollmentId: string,
  confirmed: { deviceId: string; fingerprint: string },
  rec: Recovery,
): Flow<MoveResult> {
  return async (dispatch, getState) => {
    const userId = userIdOf(getState());
    const out: MoveResult = { moved: 0, skipped: 0 };
    // 옮긴 키는 다음 목록에서 빠진다. 서버가 같은 키를 계속 돌려주는 이상 상황에서 끝없이 돌지 않게 횟수를 제한한다
    for (let round = 0; round < 20; round++) {
      let w;
      try {
        w = await withRecovery(
          () =>
            dispatch(
              devicesApi.endpoints.getEnrollmentWitness.initiate(undefined, { subscribe: false, forceRefetch: true }),
            ).unwrap(),
          rec,
        );
      } catch (e) {
        if (describeError(e).code === 'not_found') return out;
        throw e;
      }
      if (w.enrollmentId !== enrollmentId)
        throw new Error('진행 중인 등록이 바뀌었습니다. [이 기기로 확인]부터 다시 해 주세요.');
      if (
        w.newDevice.id !== confirmed.deviceId ||
        (await fingerprintOf(w.newDevice.publicKey)) !== confirmed.fingerprint.toLowerCase()
      )
        throw new FingerprintMismatch();
      const proof = await openWitnessChallenge(userId, w.enrollmentId, w.challenge);
      const { wraps } = await rewrapForNewDevice(
        userId,
        w.newDevice,
        w.items.map((i) => ({ dataKeyId: i.dataKeyId, tenantId: i.tenantId, approverWrap: i.wrap })),
      );
      if (wraps.length === 0) return out;
      for (let i = 0; i < wraps.length; i += REWRAP_PAGE) {
        const batch = wraps
          .slice(i, i + REWRAP_PAGE)
          .map(({ dataKeyId, alg, enc, wrappedDek }) => ({ dataKeyId, alg, enc, wrappedDek }));
        const r = await withRecovery(
          () =>
            dispatch(
              devicesApi.endpoints.submitWitnessRewrap.initiate(
                { body: { enrollmentId, proof, fingerprint: confirmed.fingerprint, wraps: batch } },
                { track: false },
              ),
            ).unwrap(),
          rec,
        );
        out.moved += r.rewrapped;
        out.skipped += r.skipped;
      }
    }
    throw new Error('새 기기로 옮길 키 목록이 줄지 않습니다. 잠시 뒤 다시 시도해 주세요.');
  };
}

/** 증인 기기: 이 기기로도 열 수 없는 DEK를 알린다(이 등록에서만 유효). 증명은 본문, track:false */
export function reportUnopenable(
  enrollmentId: string,
  dataKeyIds: string[],
  proof: string,
  rec: Recovery,
): Flow<number> {
  return async (dispatch) => {
    let n = 0;
    for (const dataKeyId of dataKeyIds) {
      await withRecovery(
        () =>
          dispatch(
            devicesApi.endpoints.reportUnopenableDataKey.initiate(
              { body: { enrollmentId, dataKeyId, proof } },
              { track: false },
            ),
          ).unwrap(),
        rec,
      );
      n++;
    }
    return n;
  };
}

/** 승인 기기: 누락 0이면 새 기기 활성화(DB가 세대 잠금으로 확인) */
export function activateEnrollment(enrollmentId: string, proof: string, rec: Recovery): Flow<{ deviceId: string }> {
  return async (dispatch, getState) => {
    const r = await withRecovery(
      () =>
        dispatch(
          devicesApi.endpoints.activateDeviceEnrollment.initiate(
            { id: enrollmentId, 'x-approver-proof': proof },
            { track: false },
          ),
        ).unwrap(),
      rec,
    );
    await keystore.forgetApproval(userIdOf(getState()), enrollmentId);
    return r;
  };
}

/** 승인 기기: 끝난(취소·완료) 등록의 확인 기록 정리 */
export function forgetApproval(enrollmentId: string): Flow<void> {
  return async (_dispatch, getState) => keystore.forgetApproval(userIdOf(getState()), enrollmentId);
}

/** 승인 기기: 이 브라우저에서 지문을 확인하고 아직 끝나지 않은 등록(기기 목록의 재개 링크, 검토 L4) */
export function myApprovals(): Flow<ApprovalRecord[]> {
  return async (_dispatch, getState) => keystore.listApprovals(userIdOf(getState()));
}

export interface ResumeState {
  status: string;
  rewrapTotal: number | null;
  rewrapDone: number;
  /** 지문 확인 전(code_verified)·재래핑 중이면 서버가 준 새 기기와 로컬에서 다시 계산한 지문 */
  newDevice: (NewDeviceKey & { fingerprint: string; platform: string; label: string | null }) | null;
  /** 이 브라우저가 confirm 때 확인한 새 기기(있으면 자동 대조, 없으면 사람이 다시 대조) */
  approved: ApprovalRecord | null;
  /** 재봉인 GET을 이 기기 키로 다시 연 소지 증명 c(화면 메모리에만) */
  proof: string | null;
}

/**
 * 승인 기기 재개: 등록 상태 → 지문 확인 전·재래핑 중이면 재봉인 GET으로 challenge를 다시 받아 이 기기 키로 열고(T1-4 M2·R3),
 * 새 기기 공개키의 지문을 로컬에서 다시 계산한다. 끝난 등록이면 확인 기록을 지운다
 */
export function loadEnrollmentForResume(enrollmentId: string, rec: Recovery): Flow<ResumeState> {
  return async (dispatch, getState) => {
    const userId = userIdOf(getState());
    const st = await dispatch(
      devicesApi.endpoints.getDeviceEnrollment.initiate({ id: enrollmentId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (st.status !== 'rewrapping' && st.status !== 'code_verified') {
      if (st.status !== 'pending') await keystore.forgetApproval(userId, enrollmentId);
      return { ...st, newDevice: null, approved: null, proof: null };
    }
    const approved = await keystore.loadApproval(userId, enrollmentId);
    const ch = await withRecovery(
      () =>
        dispatch(
          devicesApi.endpoints.getEnrollmentChallenge.initiate(
            { id: enrollmentId },
            { subscribe: false, forceRefetch: true },
          ),
        ).unwrap(),
      rec,
    );
    const proof = await openApproverChallenge(userId, enrollmentId, ch.approverChallenge);
    const fingerprint = await fingerprintOf(ch.newDevice.publicKey);
    if (fingerprint !== ch.newDevice.fingerprint.toLowerCase())
      throw new Error(
        '서버가 보낸 새 기기 지문이 공개키와 맞지 않습니다. 승인하지 말고 새 기기에서 다시 요청해 주세요.',
      );
    const { id, alg, publicKey, platform, label } = ch.newDevice;
    return {
      status: ch.status,
      rewrapTotal: st.rewrapTotal,
      rewrapDone: st.rewrapDone,
      newDevice: { id, alg, publicKey, platform, label, fingerprint },
      approved,
      proof,
    };
  };
}

/**
 * 기기 폐기(pending = 등록 취소). 모든 폐기는 최근 MFA가 필요하다(stepUp 후 재시도, T1-4 L2).
 * active 기기는 이 세션 기기(남는 기기)가 폐기 challenge를 이 브라우저 키로 열어 proof·issuedAt을 함께 보낸다(T1-4 H1).
 * challenge·proof는 track:false로만 오간다(state.api.mutations에 남지 않음)
 */
export function revokeDevice(
  id: string,
  reason: 'user_revoked' | 'lost' | 'storage_cleared',
  rec: Recovery,
  opts: { active: boolean } = { active: false },
): Flow<void> {
  return async (dispatch, getState) => {
    let pop: { proof: string; issuedAt: number } | undefined;
    if (opts.active) {
      const ch = await withRecovery(
        () => dispatch(devicesApi.endpoints.getRevokeChallenge.initiate({ id }, { track: false })).unwrap(),
        rec,
      );
      pop = { proof: await openRevokeChallenge(userIdOf(getState()), id, ch.challenge), issuedAt: ch.issuedAt };
    }
    await withRecovery(
      () =>
        dispatch(
          devicesApi.endpoints.revokeDevice.initiate({ id, body: { reason, ...pop } }, { track: false }),
        ).unwrap(),
      rec,
    );
  };
}
