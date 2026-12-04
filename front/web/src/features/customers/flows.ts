// 고객의 여러 단계 흐름. redux-thunk로 store의 dispatch·getState를 쓴다(UI 비의존).
// - 진료 메모·주민번호 전체: 이 기기에서 암호화해 봉투만 보내고, 받은 봉투는 이 기기 키로 푼다(D-024).
//   평문은 화면 상태(메모리)에만 있고 store·캐시·로그·토스트에 넣지 않는다(getCustomerSensitive는 봉투만 담고 keepUnusedDataFor: 0).
// - 종이 동의서: 서명된 사진·PDF를 이 기기에서 암호화해 근거로 첨부하고 동의를 기록한다. 파일 이름은 보내지 않는다.
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import { decryptEnvelopes, encryptFieldsForRecipients, type WrapForDevice } from '../../platform/keystore';
import type { PutCustomerSensitiveApiArg } from '../../platform/api/generated';
import { selectSession } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MIMES, claimsApi, uploadEncryptedFile } from '../claims';
import { customersApi } from './api';

export interface SensitiveValues {
  rrn: string | null;
  medicalNote: string | null;
}

export function readSensitive(customerId: string): Flow<SensitiveValues> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const r = await dispatch(
      customersApi.endpoints.getCustomerSensitive.initiate(
        { id: customerId },
        { subscribe: false, forceRefetch: true },
      ),
    ).unwrap();
    const items = [
      ...(r.rrnEnc ? [{ fieldTypeId: ENC_FIELD_TYPE_IDS.rrn, envelope: r.rrnEnc }] : []),
      ...(r.medicalNoteEnc ? [{ fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note, envelope: r.medicalNoteEnc }] : []),
    ];
    const plain = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], items);
    const rrn = r.rrnEnc ? plain[0]! : null;
    const medicalNote = r.medicalNoteEnc ? plain[r.rrnEnc ? 1 : 0]! : null;
    return { rrn, medicalNote };
  };
}

/** 고객 계좌 평문(봉투 안 JSON). 은행 이름은 평문 열 */
export interface AccountPlain {
  number: string;
  holderName: string;
}

/** 계좌 추가: 계좌번호·예금주를 새 DEK로 암호화해 담당 설계사 기기 전부에 래핑(2026-11-28) */
export function addAccount(
  customerId: string,
  ownerUserId: string,
  v: { bankName: string; number: string; holderName: string; label?: string },
): Flow<void> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const rk = await dispatch(
      claimsApi.endpoints.recipientKeys.initiate({ ownerUserId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (!rk.generation || rk.keys.length === 0) throw new Error('담당 설계사의 기기 키가 없어 저장할 수 없습니다.');
    const plain: AccountPlain = { number: v.number, holderName: v.holderName };
    const { dataKey, envelopes } = await encryptFieldsForRecipients(
      { tenantId: s.me!.activeTenantId!, generation: rk.generation, recipients: rk.keys },
      [{ fieldTypeId: ENC_FIELD_TYPE_IDS.bank_account, plaintext: JSON.stringify(plain) }],
    );
    await dispatch(
      customersApi.endpoints.addCustomerAccount.initiate(
        { id: customerId, body: { bankName: v.bankName, label: v.label || null, dataKey, accountEnc: envelopes[0]! } },
        { track: false },
      ),
    ).unwrap();
  };
}

/** 계좌 한 건 복호화(이 기기 키, 2단계 인증 필요) */
export function readAccount(customerId: string, accountId: string): Flow<AccountPlain> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const r = await dispatch(
      customersApi.endpoints.getCustomerAccountSensitive.initiate(
        { id: customerId, accountId },
        { subscribe: false, forceRefetch: true },
      ),
    ).unwrap();
    const [plain] = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], [
      { fieldTypeId: ENC_FIELD_TYPE_IDS.bank_account, envelope: r.accountEnc },
    ]);
    return JSON.parse(plain!) as AccountPlain;
  };
}

/** 쓸 필드만 새 DEK로 암호화해 담당 설계사(소유자)의 active 기기 전부에 래핑 */
export function writeSensitive(
  customerId: string,
  ownerUserId: string,
  version: number,
  v: { rrn?: string; medicalNote?: string },
): Flow<{ version: number }> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const rk = await dispatch(
      claimsApi.endpoints.recipientKeys.initiate({ ownerUserId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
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
    const body: PutCustomerSensitiveApiArg['body'] = {
      version,
      dataKey,
      ...(v.rrn !== undefined ? { rrnEnc: envelopes[fields.findIndex((f) => f.key === 'rrnEnc')]! } : {}),
      ...(v.medicalNote !== undefined
        ? { medicalNoteEnc: envelopes[fields.findIndex((f) => f.key === 'medicalNoteEnc')]! }
        : {}),
    };
    return dispatch(
      customersApi.endpoints.putCustomerSensitive.initiate(
        {
          id: customerId,
          body,
        },
        { track: false },
      ),
    ).unwrap();
  };
}

/** 종이 동의서 근거 파일(consent_evidence) 암호화 업로드 → 동의 기록(paper_upload) */
export function recordPaperConsent(
  customerId: string,
  ownerUserId: string,
  documentIds: string[],
  file: File,
  /** 문서 하나를 기록할 때마다(부분 실패 뒤 재시도가 이미 기록한 문서를 다시 기록하지 않게 화면이 선택에서 뺀다) */
  onRecorded?: (consentDocumentId: string) => void,
): Flow<void> {
  return async (dispatch) => {
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.type))
      throw new Error('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.');
    // 읽기·암호화 전에 크기부터(큰 파일을 통째로 메모리에 올린 뒤에야 실패하지 않게)
    if (file.size > ATTACHMENT_MAX_BYTES) throw new Error('파일은 20MB 이하만 올릴 수 있습니다.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const evidenceFileId = await dispatch(
      uploadEncryptedFile(
        ownerUserId,
        'consent_evidence',
        file.type,
        bytes,
        '담당 설계사의 기기 키가 없어 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
      ),
    );
    for (const consentDocumentId of documentIds) {
      await dispatch(
        customersApi.endpoints.recordConsent.initiate(
          {
            id: customerId,
            body: { consentDocumentId, granted: true, method: 'paper_upload', evidenceFileId },
          },
          { track: false },
        ),
      ).unwrap();
      onRecorded?.(consentDocumentId);
    }
  };
}

/** 증권 파일(policy_certificate) 암호화 업로드 → 계약에 연결(FN-061) */
export function attachCertificate(
  policy: { id: string; version: number },
  ownerUserId: string,
  file: File,
): Flow<void> {
  return async (dispatch) => {
    if (!(ATTACHMENT_MIMES as readonly string[]).includes(file.type))
      throw new Error('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.');
    // 암호문(봉투)도 서버 상한 안에 들어가야 한다
    if (file.size === 0 || file.size > ATTACHMENT_MAX_BYTES - 64)
      throw new Error('20MB보다 작은 파일만 올릴 수 있습니다.');
    const fileId = await dispatch(
      uploadEncryptedFile(
        ownerUserId,
        'policy_certificate',
        file.type,
        new Uint8Array(await file.arrayBuffer()),
        '담당 설계사의 기기 키가 없어 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
      ),
    );
    await dispatch(
      customersApi.endpoints.setPolicyCertificate.initiate(
        { id: policy.id, body: { version: policy.version, fileId } },
        { track: false },
      ),
    ).unwrap();
  };
}
