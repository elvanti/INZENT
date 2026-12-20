// 수동 발송 흐름(D-053 T2-5, FN-065). redux-thunk라 UI 비의존이다.
// - openDeliveryPdf: 이 기기 키로 청구서 PDF를 복호화해 바이트를 돌려준다. 평문은 호출자의 지역 변수에만 두고 store·캐시에 넣지 않는다.
//   (파일 키는 민감 응답이라 keepUnusedDataFor 0, 암호문은 track:false 변이로 받아 mutations에 남지 않는다)
// - recordTargetOutcome·sendTargetFax: 청구가 sending이 아니면 transitionClaim(sending, claim.send + 최근 MFA는 호출 전에 확보) 뒤 기록·전송.
//   같은 requestNo로 다시 불러도 안전하다(전이는 상태가 sending이 아닐 때만, 기록·전송은 서버 멱등).
import type { Flow } from '../../state/store';
import { claimsApi, openEncryptedFile, uploadEncryptedFile } from '../claims';
import { deliveryApi } from './api';
import { faxNeedsConfirmation } from './model';

export const openDeliveryPdf = (fileId: string): Flow<Uint8Array> => openEncryptedFile(fileId);

/** 증빙 파일(claim_attachment 용도): 담당 설계사 기기 키로 암호화해 올리고 파일 id를 돌려준다 */
export function uploadEvidence(ownerUserId: string, mime: string, bytes: Uint8Array): Flow<string> {
  return uploadEncryptedFile(
    ownerUserId,
    'claim_attachment',
    mime,
    bytes,
    '담당 설계사의 기기 키가 없어 증빙을 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
  );
}

export interface OutcomeInput {
  claimId: string;
  targetId: string;
  requestNo: string;
  outcome: 'delivered' | 'failed';
  receiverNumber: string | null;
  note: string | null;
  evidenceFileId: string | null;
}

/**
 * 청구가 sending 이면 바로 act, 아니면 먼저 act 를 해 본다: 응답을 잃은 재시도면 서버가 그대로 재생한다(그 사이 sent·failed 가 된 청구를
 * 다시 sending 으로 돌리지 않는다). 처음이면 서버가 claim_not_sending 으로 거부한다 → 그때만 전송 시작(sending) 뒤 act.
 * 끝나면 성공·실패 모두 청구·전달 현황을 다시 읽는다(서버 상태가 바뀌었을 수 있다)
 */
function inSending<T>(claimId: string, act: () => Promise<T>): Flow<T> {
  return async (dispatch) => {
    try {
      const claim = await dispatch(
        claimsApi.endpoints.getClaim.initiate({ id: claimId }, { subscribe: false, forceRefetch: true }),
      ).unwrap();
      if (claim.status === 'sending') return await act();
      try {
        return await act();
      } catch (e) {
        if ((e as { data?: { error?: { code?: string } } })?.data?.error?.code !== 'claim_not_sending') throw e;
        await dispatch(
          claimsApi.endpoints.transitionClaim.initiate(
            { id: claimId, body: { to: 'sending', version: claim.version } },
            { track: false },
          ),
        ).unwrap();
        return await act();
      }
    } finally {
      dispatch(
        claimsApi.util.invalidateTags([
          { type: 'Claim', id: claimId },
          { type: 'Claim', id: 'LIST' },
        ]),
      );
      dispatch(deliveryApi.util.invalidateTags([{ type: 'Delivery', id: claimId }]));
    }
  };
}

export function recordTargetOutcome(input: OutcomeInput): Flow<{ replayed: boolean; claimStatus: string }> {
  return async (dispatch) => {
    // 결과 기록(멱등 requestNo). 서버는 같은 requestNo 재전송을 청구 상태 검사보다 먼저 재생한다
    const r = await dispatch(
      inSending(input.claimId, () =>
        dispatch(
          deliveryApi.endpoints.recordDeliveryOutcome.initiate(
            {
              targetId: input.targetId,
              body: {
                requestNo: input.requestNo,
                channel: 'self_manual',
                outcome: input.outcome,
                receiverNumber: input.receiverNumber,
                note: input.note,
                evidenceFileId: input.evidenceFileId,
              },
            },
            { track: false },
          ),
        ).unwrap(),
      ),
    );
    return { replayed: r.replayed, claimStatus: r.claimStatus };
  };
}

/**
 * 팩스 자동 전송(팝빌): 이 기기에서 청구서 PDF를 복호화해 서버로 보내면 서버가 저장하지 않고 팩스 업체에 넘긴다.
 * 평문은 이 함수의 지역 변수에만 둔다(store·캐시에 넣지 않는다, track:false). 같은 requestNo 재시도는 서버가 다시 보내지 않는다.
 * 같은 요청 번호를 다시 조회하면 종결된 상태와 결과 코드가 올 수 있다.
 */
export function sendTargetFax(input: {
  claimId: string;
  targetId: string;
  fileId: string;
  requestNo: string;
}): Flow<{ status: string; replayed: boolean; vendorResultCode: number | null }> {
  return async (dispatch) => {
    const pdf = await dispatch(openDeliveryPdf(input.fileId));
    const r = await dispatch(
      inSending(input.claimId, () =>
        dispatch(
          deliveryApi.endpoints.sendFaxPdf.initiate(
            { targetId: input.targetId, requestNo: input.requestNo, pdf },
            { track: false },
          ),
        ).unwrap(),
      ),
    );
    return { status: r.transmission.status, replayed: r.replayed, vendorResultCode: r.transmission.vendorResultCode };
  };
}

/**
 * 대상의 마지막 기록이 수신 확인이 필요한 팩스 결과(506·517)면 그 기록 id. 서버에서 새로 읽는다(다른 창에서 보낸 결과가 이 화면에
 * 아직 없을 수 있다). 읽은 결과는 발송 화면 캐시에도 들어가 확인 안내가 바로 뜬다
 */
export function unconfirmedFaxOf(claimId: string, targetId: string): Flow<string | null> {
  return async (dispatch) => {
    const d = await dispatch(
      deliveryApi.endpoints.getClaimDelivery.initiate({ claimId }, { forceRefetch: true, subscribe: false }),
    ).unwrap();
    const last = d.targets.find((t) => t.claimTargetId === targetId)?.transmissions.at(-1);
    return last?.channel === 'popbill_fax' && faxNeedsConfirmation(last.vendorResultCode) ? last.id : null;
  };
}
