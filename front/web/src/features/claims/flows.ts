// 청구의 여러 단계 흐름(암호화 → 파일 등록 → 암호문 업로드 → 연결). redux-thunk로 store의 dispatch·getState를 쓴다(UI 비의존).
// 서버·저장소에는 암호문만 간다. 사용 키는 청구 담당 설계사 기기 전부에 래핑한다.
import type { ThunkAction, UnknownAction } from '@reduxjs/toolkit';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { encryptBytesForRecipients, envelopeBytes, sha256Hex } from '../../platform/keystore';
import { selectSession } from '../../state/sessionSlice';
import type { RootState } from '../../state/store';
import { claimsApi } from './api';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MIMES, pagesOf } from './model/attachments';
import type { AddInPersonSignatureApiArg } from '../../platform/api/generated';
import type { AttachmentKind, ClaimDetail } from './model/types';

type PartyRole = AddInPersonSignatureApiArg['body']['partyRole'];

export type Flow<R> = ThunkAction<Promise<R>, RootState, unknown, UnknownAction>;

type FilePurpose = 'claim_attachment' | 'consent_evidence' | 'signature_image';

/** bytes를 담당 설계사 기기 키로 암호화해 파일로 등록하고 암호문을 올린다. 파일 id를 돌려준다 */
export function uploadEncryptedFile(
  ownerUserId: string,
  purpose: FilePurpose,
  mime: string,
  bytes: Uint8Array,
  noKeyMessage: string,
  pageCount?: number,
): Flow<string> {
  return async (dispatch, getState) => {
    const tenantId = selectSession(getState()).me!.activeTenantId!;
    const rk = await dispatch(
      claimsApi.endpoints.recipientKeys.initiate({ ownerUserId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (!rk.generation || rk.keys.length === 0) throw new Error(noKeyMessage);
    const { dataKey, envelopes } = await encryptBytesForRecipients(
      { tenantId, generation: rk.generation, recipients: rk.keys },
      [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes }],
    );
    const cipher = envelopeBytes(envelopes[0]!);
    const f = await dispatch(
      claimsApi.endpoints.registerFile.initiate(
        {
          body: {
            purpose,
            mime,
            sizeBytes: bytes.length,
            cipherBytes: cipher.length,
            sha256Cipher: await sha256Hex(cipher),
            dataKey,
            ownerUserId,
            ...(pageCount && pageCount > 1 ? { pageCount } : {}),
          },
        },
        { track: false },
      ),
    ).unwrap();
    await dispatch(
      claimsApi.endpoints.uploadFileBytes.initiate({ id: f.fileId, bytes: cipher }, { track: false }),
    ).unwrap();
    return f.fileId;
  };
}

/** 사진·PDF 첨부: 검증 → 암호화 업로드 → 청구에 연결(갱신된 첨부 목록은 리듀서가 캐시에 반영) */
export function uploadAttachment(
  claim: ClaimDetail,
  file: File,
  kind: AttachmentKind,
  imageMode: 'original' | 'scan',
): Flow<void> {
  return async (dispatch) => {
    if (!(ATTACHMENT_MIMES as readonly string[]).includes(file.type))
      throw new Error('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.');
    if (file.size > ATTACHMENT_MAX_BYTES) throw new Error('파일 하나는 20MB까지 올릴 수 있습니다.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const pageCount = await pagesOf(file, bytes);
    const fileId = await dispatch(
      uploadEncryptedFile(
        claim.ownerUserId,
        'claim_attachment',
        file.type,
        bytes,
        '담당 설계사의 기기 키가 없어 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
        pageCount,
      ),
    );
    await dispatch(
      claimsApi.endpoints.addAttachment.initiate(
        { id: claim.id, body: { fileId, kind, imageMode, pageCount } },
        { track: false },
      ),
    ).unwrap();
  };
}

/** 대면 서명: 서명 PNG를 암호화 업로드(signature_image) → 서명 행 */
export function saveInPersonSignature(
  claim: ClaimDetail,
  role: string,
  signerName: string,
  png: Uint8Array,
  previewText: string,
): Flow<void> {
  return async (dispatch) => {
    const imageFileId = await dispatch(
      uploadEncryptedFile(
        claim.ownerUserId,
        'signature_image',
        'image/png',
        png,
        '담당 설계사의 기기 키가 없어 서명을 저장할 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
      ),
    );
    await dispatch(
      claimsApi.endpoints.addInPersonSignature.initiate(
        {
          id: claim.id,
          body: {
            partyRole: role as PartyRole,
            signerName,
            imageFileId,
            previewSha256: await sha256Hex(new TextEncoder().encode(previewText)),
          },
        },
        { track: false },
      ),
    ).unwrap();
  };
}
