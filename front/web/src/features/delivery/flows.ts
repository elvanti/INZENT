// 수동 발송 흐름(D-053 T2-5, FN-065). redux-thunk라 UI 비의존이다.
// - openDeliveryPdf: 이 기기 키로 청구서 PDF를 복호화해 바이트를 돌려준다. 평문은 호출자의 지역 변수에만 두고 store·캐시에 넣지 않는다.
//   (파일 키는 민감 응답이라 keepUnusedDataFor 0, 암호문은 track:false 변이로 받아 mutations에 남지 않는다)
// - recordTargetOutcome: 청구가 sending이 아니면 transitionClaim(sending, claim.send + 최근 MFA는 호출 전에 확보) → recordDeliveryOutcome.
//   같은 requestNo로 다시 불러도 안전하다(전이는 상태가 sending이 아닐 때만, 기록은 서버 멱등).
import { createFieldCrypto, envelopeBytes, keystore } from '../../platform/keystore';
import { selectSession } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { claimPdfApi, claimsApi, uploadEncryptedFile } from '../claims';
import { deliveryApi } from './api';

export function openDeliveryPdf(fileId: string): Flow<Uint8Array> {
  return async (dispatch, getState) => {
    const me = selectSession(getState()).me!;
    const key = await dispatch(
      claimsApi.endpoints.getFileKey.initiate({ id: fileId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const cipher = await dispatch(
      claimPdfApi.endpoints.fetchFileCipher.initiate({ id: fileId }, { track: false }),
    ).unwrap();
    return createFieldCrypto(keystore.forUser(me.user.id)).decryptField({
      tenantId: me.activeTenantId!,
      fieldType: 'file',
      envelope: envelopeBytes(cipher),
      wrap: {
        dataKeyId: key.dataKeyId,
        deviceKeyId: me.security.sessionDeviceId ?? '',
        alg: key.alg,
        enc: envelopeBytes(key.enc),
        wrappedDek: envelopeBytes(key.wrappedDek),
      },
    });
  };
}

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
      // 1) 청구를 sending으로(이미 sending이면 건너뜀). 서버의 현재 상태·version으로 판단한다
      const claim = await dispatch(
        claimsApi.endpoints.getClaim.initiate({ id: input.claimId }, { subscribe: false, forceRefetch: true }),
      ).unwrap();
      if (claim.status !== 'sending')
        await dispatch(
          claimsApi.endpoints.transitionClaim.initiate(
            { id: input.claimId, body: { to: 'sending', version: claim.version } },
            { track: false },
          ),
        ).unwrap();
      // 2) 결과 기록(멱등 requestNo)
      const r = await dispatch(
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
      return { replayed: r.replayed, claimStatus: r.claimStatus };
    } finally {
      // 성공·실패 모두 서버 상태가 바뀌었을 수 있으니 청구·전달 현황을 다시 읽는다
      refreshed();
      dispatch(deliveryApi.util.invalidateTags([{ type: 'Delivery', id: input.claimId }]));
    }
  };
}
