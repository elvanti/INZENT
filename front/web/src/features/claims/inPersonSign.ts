// 대면 서명(TASK-064 웹): 이 기기에서 받은 서명 PNG를 청구 담당 설계사 기기 전부에 래핑한 새 DEK로 암호화 →
// 파일 등록(signature_image) → 암호문 업로드 → 서명 행. 서버·저장소에는 암호문만 간다.
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { encryptBytesForRecipients, envelopeBytes, sha256Hex } from '../../platform/keystore';
import { useSessionStore } from '../../state/session';
import { claimsApi, type ClaimDetail } from './api';

export async function saveInPersonSignature(
  claim: ClaimDetail,
  role: string,
  signerName: string,
  png: Uint8Array,
  previewText: string,
) {
  const tenantId = useSessionStore.getState().me!.activeTenantId!;
  const rk = await claimsApi.recipientKeys(claim.ownerUserId);
  if (!rk.generation || rk.keys.length === 0)
    throw new Error('담당 설계사의 기기 키가 없어 서명을 저장할 수 없습니다. 보안 설정에서 기기를 등록해 주세요.');
  const { dataKey, envelopes } = await encryptBytesForRecipients(
    { tenantId, generation: rk.generation, recipients: rk.keys },
    [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: png }],
  );
  const cipher = envelopeBytes(envelopes[0]!);
  const f = await claimsApi.registerFile({
    purpose: 'signature_image',
    mime: 'image/png',
    sizeBytes: png.length,
    cipherBytes: cipher.length,
    sha256Cipher: await sha256Hex(cipher),
    dataKey,
    ownerUserId: claim.ownerUserId,
  });
  await claimsApi.uploadFile(f.fileId, cipher);
  return claimsApi.addSignature(claim.id, {
    partyRole: role,
    signerName,
    imageFileId: f.fileId,
    previewSha256: await sha256Hex(new TextEncoder().encode(previewText)),
  });
}
