// 수동 발송 흐름(D-053 T2-5, FN-065). redux-thunk라 UI 비의존이다.
// - openDeliveryPdf: 이 기기 키로 청구서 PDF를 복호화해 바이트를 돌려준다. 평문은 호출자의 지역 변수에만 두고 store·캐시에 넣지 않는다.
//   (파일 키는 민감 응답이라 keepUnusedDataFor 0, 암호문은 track:false 변이로 받아 mutations에 남지 않는다)
// - recordTargetOutcome: 청구가 sending이 아니면 transitionClaim(sending, claim.send + 최근 MFA는 호출 전에 확보) → recordDeliveryOutcome.
//   같은 requestNo로 다시 불러도 안전하다(전이는 상태가 sending이 아닐 때만, 기록은 서버 멱등).
import type { Flow } from '../../state/store';
import { claimsApi, openEncryptedFile, uploadEncryptedFile } from '../claims';
import { deliveryApi } from './api';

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

export function recordTargetOutcome(input: OutcomeInput): Flow<{ replayed: boolean; claimStatus: string }> {
  return async (dispatch) => {
    const refreshed = () =>
      dispatch(
        claimsApi.util.invalidateTags([
          { type: 'Claim', id: input.claimId },
          { type: 'Claim', id: 'LIST' },
        ]),
      );
    try {
      // 결과 기록(멱등 requestNo). 서버는 같은 requestNo 재전송을 청구 상태 검사보다 먼저 재생한다
      const record = () =>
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
        ).unwrap();
      const claim = await dispatch(
        claimsApi.endpoints.getClaim.initiate({ id: input.claimId }, { subscribe: false, forceRefetch: true }),
      ).unwrap();
      let r: Awaited<ReturnType<typeof record>>;
      if (claim.status === 'sending') r = await record();
      else {
        // 먼저 기록해 본다: 응답을 잃은 재시도면 그대로 재생된다(그 사이 sent·failed 가 된 청구를 다시 sending 으로 돌리지 않는다).
        // 처음 기록이면 서버가 claim_not_sending 으로 거부한다 → 그때만 전송 시작(sending) 뒤 기록
        try {
          r = await record();
        } catch (e) {
          if ((e as { data?: { error?: { code?: string } } })?.data?.error?.code !== 'claim_not_sending') throw e;
          await dispatch(
            claimsApi.endpoints.transitionClaim.initiate(
              { id: input.claimId, body: { to: 'sending', version: claim.version } },
              { track: false },
            ),
          ).unwrap();
          r = await record();
        }
      }
      return { replayed: r.replayed, claimStatus: r.claimStatus };
    } finally {
      // 성공·실패 모두 서버 상태가 바뀌었을 수 있으니 청구·전달 현황을 다시 읽는다
      refreshed();
      dispatch(deliveryApi.util.invalidateTags([{ type: 'Delivery', id: input.claimId }]));
    }
  };
}
