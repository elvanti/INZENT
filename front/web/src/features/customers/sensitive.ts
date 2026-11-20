// 고객 민감 필드(진료 메모·주민번호 전체): 이 기기에서 암호화해 봉투만 보내고, 받은 봉투는 이 기기 키로 푼다(D-024).
// 평문은 화면 상태(메모리)에만 있고 저장소·로그·토스트에 넣지 않는다.
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { api } from '../../platform/api';
import {
  decryptEnvelopes,
  encryptFieldsForRecipients,
  type RecipientKey,
  type WrapForDevice,
} from '../../platform/keystore';
import { useSessionStore } from '../../state/session';

export interface SensitiveValues {
  rrn: string | null;
  medicalNote: string | null;
}

export async function readSensitive(customerId: string): Promise<SensitiveValues> {
  const s = useSessionStore.getState();
  const r = await api.request<{ rrnEnc: string | null; medicalNoteEnc: string | null; wraps: WrapForDevice[] }>(
    `/customers/${customerId}/sensitive`,
  );
  const items = [
    ...(r.rrnEnc ? [{ fieldTypeId: ENC_FIELD_TYPE_IDS.rrn, envelope: r.rrnEnc }] : []),
    ...(r.medicalNoteEnc ? [{ fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note, envelope: r.medicalNoteEnc }] : []),
  ];
  const plain = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps, items);
  const rrn = r.rrnEnc ? plain[0]! : null;
  const medicalNote = r.medicalNoteEnc ? plain[r.rrnEnc ? 1 : 0]! : null;
  return { rrn, medicalNote };
}

/** 쓸 필드만 새 DEK로 암호화해 담당 설계사(소유자)의 active 기기 전부에 래핑 */
export async function writeSensitive(
  customerId: string,
  ownerUserId: string,
  version: number,
  v: { rrn?: string; medicalNote?: string },
): Promise<{ version: number }> {
  const s = useSessionStore.getState();
  const rk = await api.request<{ generation: number | null; keys: RecipientKey[] }>(
    `/recipient-keys?ownerUserId=${ownerUserId}`,
  );
  if (!rk.generation || rk.keys.length === 0) throw new Error('담당 설계사의 기기 키가 없어 저장할 수 없습니다.');
  const fields = [
    ...(v.rrn !== undefined ? [{ key: 'rrnEnc', fieldTypeId: ENC_FIELD_TYPE_IDS.rrn, plaintext: v.rrn }] : []),
    ...(v.medicalNote !== undefined
      ? [{ key: 'medicalNoteEnc', fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note, plaintext: v.medicalNote }]
      : []),
  ];
  const { dataKey, envelopes } = await encryptFieldsForRecipients(
    { tenantId: s.me!.activeTenantId!, generation: rk.generation, recipients: rk.keys },
    fields,
  );
  const body: Record<string, unknown> = { version, dataKey };
  fields.forEach((f, i) => (body[f.key] = envelopes[i]));
  return api.request<{ version: number }>(`/customers/${customerId}/sensitive`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}
