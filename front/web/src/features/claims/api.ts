// 청구 API(TASK-062 서버) 호출. 템플릿 값은 비민감만 보낸다(민감 항목은 암호화 입력 경로 준비 전이라 서버가 거부).
import type { ClaimAccidentType, ClaimStatus, InsuranceLine } from '@bozone/shared';
import { api } from '../../platform/api';

export interface ClaimTarget {
  seq: number;
  insurerId: number;
  insurerName?: string;
  status: string;
  isGroupInsurance?: boolean;
}
export interface ClaimSummary {
  id: string;
  claimNo: number;
  line: InsuranceLine;
  status: ClaimStatus;
  tab: string | null;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  updatedAt: string;
}
export interface ClaimDetail extends ClaimSummary {
  templateId: string;
  signMode: 'in_person' | 'untact';
  accidentType: ClaimAccidentType | null;
  accidentDate: string | null;
  values: Record<string, unknown>;
  memo: string | null;
  version: number;
  targets: ClaimTarget[];
}
export interface ClaimContent {
  signMode: 'in_person' | 'untact';
  insuredCustomerId: string | null;
  insuredName: string;
  accidentType: ClaimAccidentType | null;
  accidentDate: string | null;
  insuredIsMinor: boolean;
  values: Record<string, unknown>;
}
export interface Insurer {
  id: number;
  code: string;
  name: string;
  shortName: string;
  faxAvailable: boolean;
  supportsGroupInsurance: boolean;
}
export type AttachmentKind = 'document' | 'fax_memo' | 'id_card';
export interface AttachmentRow {
  id: string;
  fileId: string;
  kind: AttachmentKind;
  pageOrder: number;
  imageMode: 'original' | 'scan';
  pageCount: number;
  uploadedBy: string;
}
export interface AttachmentList {
  items: AttachmentRow[];
  totalPages: number;
}
export interface SignatureRow {
  id: string;
  partyRole: string;
  signerName: string;
  method: string;
  imageFileId: string;
  signedAt: string;
  invalidatedAt: string | null;
}
export interface SigningLinkRow {
  id: string;
  roles: string[];
  status: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: string;
  openedAt: string | null;
  submittedAt: string | null;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export const claimsApi = {
  list: (p: { tab?: string; customerId?: string; limit?: number; offset?: number }) => {
    const qs = new URLSearchParams({
      tab: p.tab ?? 'all',
      limit: String(p.limit ?? 20),
      offset: String(p.offset ?? 0),
    });
    if (p.customerId) qs.set('customerId', p.customerId);
    return api.request<{ items: ClaimSummary[]; total: number }>(`/claims?${qs}`);
  },
  get: (id: string) => api.request<ClaimDetail>(`/claims/${id}`),
  create: (line: InsuranceLine, c: ClaimContent) => api.request<ClaimDetail>('/claims', json('POST', { line, ...c })),
  update: (id: string, version: number, c: ClaimContent) =>
    api.request<ClaimDetail>(`/claims/${id}`, json('PATCH', { version, ...c })),
  setTargets: (id: string, targets: { insurerId: number; isGroupInsurance?: boolean }[]) =>
    api.request<ClaimDetail>(`/claims/${id}/targets`, json('PUT', { targets })),
  transition: (id: string, version: number, to: 'canceled' | 'draft' | 'signed') =>
    api.request<ClaimDetail>(`/claims/${id}/status`, json('POST', { to, version })),
  signatures: (id: string) => api.request<{ items: SignatureRow[] }>(`/claims/${id}/signatures`),
  addSignature: (
    id: string,
    b: { partyRole: string; signerName: string; imageFileId: string; previewSha256: string },
  ) => api.request<SignatureRow>(`/claims/${id}/signatures`, json('POST', b)),
  registerFile: (b: {
    purpose: string;
    mime: string;
    sizeBytes: number;
    cipherBytes: number;
    sha256Cipher: string;
    dataKey: unknown;
    ownerUserId?: string;
  }) => api.request<{ fileId: string; uploadPath: string }>('/files', json('POST', b)),
  uploadFile: (fileId: string, bytes: Uint8Array) =>
    api.request<null>(`/files/${fileId}/content`, {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream' },
      body: bytes.slice().buffer,
    }),
  recipientKeys: (ownerUserId: string) =>
    api.request<{ generation: number | null; keys: { deviceKeyId: string; alg: string; publicKey: string }[] }>(
      `/recipient-keys?ownerUserId=${ownerUserId}`,
    ),
  attachments: (id: string) => api.request<AttachmentList>(`/claims/${id}/attachments`),
  addAttachment: (
    id: string,
    b: { fileId: string; kind: AttachmentKind; imageMode: 'original' | 'scan'; pageCount: number },
  ) => api.request<AttachmentList>(`/claims/${id}/attachments`, json('POST', b)),
  reorderAttachments: (id: string, ids: string[]) =>
    api.request<AttachmentList>(`/claims/${id}/attachments/order`, json('PUT', { ids })),
  removeAttachment: (id: string, attachmentId: string) =>
    api.request<AttachmentList | null>(`/claims/${id}/attachments/${attachmentId}`, { method: 'DELETE' }),
  insurers: (line: InsuranceLine) => api.request<{ items: Insurer[] }>(`/insurers?line=${line}`),
  issueLink: (id: string, roles: string[], recipientPhoneLast4?: string) =>
    api.request<{ requestId: string; link: string; expiresAt: string }>(
      `/claims/${id}/signing-links`,
      json('POST', { roles, ...(recipientPhoneLast4 ? { recipientPhoneLast4 } : {}) }),
    ),
  links: (id: string) => api.request<{ items: SigningLinkRow[] }>(`/claims/${id}/signing-links`),
  revokeLink: (linkId: string) => api.request<null>(`/signing-links/${linkId}/revoke`, { method: 'POST' }),
};
