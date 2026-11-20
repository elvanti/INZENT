// 첨부(TASK-065 웹): 사진·PDF를 이 기기에서 암호화(청구 담당 설계사 기기 전부에 래핑) → 파일 등록·암호문 업로드 → 청구에 연결.
// 파일 이름은 서버로 보내지 않는다(이름에 고객 정보가 섞이기 쉬움).
import { countPdfPages } from '@bozone/pdf';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { encryptBytesForRecipients, envelopeBytes, sha256Hex } from '../../platform/keystore';
import { useSessionStore } from '../../state/session';
import { claimsApi, type AttachmentKind, type ClaimDetail } from './api';

export const ATTACHMENT_MAX_PAGES = 50;
export const ATTACHMENT_MAX_BYTES = 20 * 1024 * 1024;
export const ATTACHMENT_MIMES = ['image/jpeg', 'image/png', 'application/pdf'] as const;
export const ATTACHMENT_KIND_LABELS: Record<AttachmentKind, string> = {
  document: '청구 서류',
  id_card: '신분증',
  fax_memo: '팩스 메모',
};

export async function pagesOf(file: File, bytes: Uint8Array): Promise<number> {
  return file.type === 'application/pdf' ? countPdfPages(bytes) : 1;
}

export async function uploadAttachment(
  claim: ClaimDetail,
  file: File,
  kind: AttachmentKind,
  imageMode: 'original' | 'scan',
) {
  if (!(ATTACHMENT_MIMES as readonly string[]).includes(file.type))
    throw new Error('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.');
  if (file.size > ATTACHMENT_MAX_BYTES) throw new Error('파일 하나는 20MB까지 올릴 수 있습니다.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pageCount = await pagesOf(file, bytes);
  const tenantId = useSessionStore.getState().me!.activeTenantId!;
  const rk = await claimsApi.recipientKeys(claim.ownerUserId);
  if (!rk.generation || rk.keys.length === 0)
    throw new Error('담당 설계사의 기기 키가 없어 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.');
  const { dataKey, envelopes } = await encryptBytesForRecipients(
    { tenantId, generation: rk.generation, recipients: rk.keys },
    [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes }],
  );
  const cipher = envelopeBytes(envelopes[0]!);
  const f = await claimsApi.registerFile({
    purpose: 'claim_attachment',
    mime: file.type,
    sizeBytes: bytes.length,
    cipherBytes: cipher.length,
    sha256Cipher: await sha256Hex(cipher),
    dataKey,
    ownerUserId: claim.ownerUserId,
    ...(pageCount > 1 ? { pageCount } : {}),
  } as Parameters<typeof claimsApi.registerFile>[0]);
  await claimsApi.uploadFile(f.fileId, cipher);
  return claimsApi.addAttachment(claim.id, { fileId: f.fileId, kind, imageMode, pageCount });
}
