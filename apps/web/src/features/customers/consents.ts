// 동의 기록(TASK-044 서버): 상태 조회, 종이 동의서(서명된 사진·PDF)를 이 기기에서 암호화해 근거로 첨부하고 기록.
import { ENC_FIELD_TYPE_IDS, type ConsentType } from '@bozone/shared';
import { api } from '../../platform/api';
import { encryptBytesForRecipients, envelopeBytes, sha256Hex } from '../../platform/keystore';
import { useSessionStore } from '../../state/session';
import { claimsApi } from '../claims/api';

export interface ConsentStatus {
  consentType: ConsentType;
  state: 'valid' | 'revoked' | 'expired' | 'refused' | 'invalid' | 'missing';
  outdated: boolean;
  recordId: string | null;
  documentVersion: string | null;
}
export interface ConsentDocument {
  id: string;
  consentType: ConsentType;
  version: string;
  effectiveAt: string;
  requiresReconsent: boolean;
}
const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const consentsApi = {
  statuses: (customerId: string) =>
    api.request<{ ready: boolean; statuses: ConsentStatus[] }>(`/customers/${customerId}/consents`),
  documents: () => api.request<{ items: ConsentDocument[] }>('/consent-documents'),
  revoke: (recordId: string) => api.request<unknown>(`/consents/${recordId}/revoke`, { method: 'POST' }),
};

/** 종이 동의서 근거 파일(consent_evidence) 암호화 업로드 → 동의 기록(paper_upload). 파일 이름은 보내지 않는다 */
export async function recordPaperConsent(customerId: string, ownerUserId: string, documentIds: string[], file: File) {
  if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type))
    throw new Error('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const tenantId = useSessionStore.getState().me!.activeTenantId!;
  const rk = await claimsApi.recipientKeys(ownerUserId);
  if (!rk.generation || rk.keys.length === 0)
    throw new Error('담당 설계사의 기기 키가 없어 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.');
  const { dataKey, envelopes } = await encryptBytesForRecipients(
    { tenantId, generation: rk.generation, recipients: rk.keys },
    [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes }],
  );
  const cipher = envelopeBytes(envelopes[0]!);
  const f = await claimsApi.registerFile({
    purpose: 'consent_evidence',
    mime: file.type,
    sizeBytes: bytes.length,
    cipherBytes: cipher.length,
    sha256Cipher: await sha256Hex(cipher),
    dataKey,
    ownerUserId,
  });
  await claimsApi.uploadFile(f.fileId, cipher);
  for (const consentDocumentId of documentIds)
    await api.request<{ id: string }>(
      `/customers/${customerId}/consents`,
      json('POST', { consentDocumentId, granted: true, method: 'paper_upload', evidenceFileId: f.fileId }),
    );
}
