// 고객의 여러 단계 흐름. redux-thunk로 store의 dispatch·getState를 쓴다(UI 비의존).
// - 주민번호 전체: 이 기기에서 암호화해 봉투만 보낸다(D-024).
// - 진료 메모·계좌번호는 평문 칸이다(0054, 2026-12-10 사용자 결정). 옛 기기 키 암호문이 남은 값은 키가 있는 기기에서
//   고객 화면을 열 때 이 기기에서 풀어 평문 칸으로 옮긴다(서버가 같은 UPDATE 로 암호문을 비운다).
import { ENC_FIELD_TYPE_IDS, type CustomerFields } from '@inzent/shared';
import { decryptEnvelopes, encryptFieldsForRecipients, type WrapForDevice } from '../../platform/keystore';
import { sameSessionOwner, selectSession } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MIMES, claimsApi, uploadEncryptedFile } from '../claims';
import { customersApi, newCustomerId } from './api';
import { errorOf } from '../../platform/api/errors';

/** 옛 진료 메모 암호문을 이 기기 키로 풀어 평문 칸으로 옮긴다. 옮길 것이 없으면(다른 기기가 먼저 옮겼다) 아무것도 하지 않는다 */
export function migrateLegacyMedicalNote(customerId: string, version: number): Flow<void> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const r = await dispatch(
      customersApi.endpoints.getCustomerSensitive.initiate(
        { id: customerId },
        { subscribe: false, forceRefetch: true },
      ),
    ).unwrap();
    if (!r.medicalNoteEnc) return;
    const [note] = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], [
      { fieldTypeId: ENC_FIELD_TYPE_IDS.medical_note, envelope: r.medicalNoteEnc },
    ]);
    if (!sameSessionOwner(s, selectSession(getState()))) return;
    await dispatch(
      customersApi.endpoints.putCustomerMedicalNote.initiate(
        { id: customerId, body: { version, medicalNote: note || null } },
        { track: false },
      ),
    ).unwrap();
  };
}

/** 옛 계좌 암호문 한 건을 이 기기 키로 풀어 평문 칸으로 옮긴다 */
export function migrateLegacyAccount(customerId: string, accountId: string, version: number): Flow<void> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const r = await dispatch(
      customersApi.endpoints.getCustomerAccountSensitive.initiate(
        { id: customerId, accountId },
        { subscribe: false, forceRefetch: true },
      ),
    )
      .unwrap()
      .catch((e: unknown) => {
        if (errorOf(e).status !== 404) throw e;
        if (sameSessionOwner(s, selectSession(getState())))
          dispatch(customersApi.util.invalidateTags([{ type: 'Account', id: customerId }]));
        return null;
      });
    if (!r) return;
    const [plain] = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], [
      { fieldTypeId: ENC_FIELD_TYPE_IDS.bank_account, envelope: r.accountEnc },
    ]);
    if (!sameSessionOwner(s, selectSession(getState()))) return;
    const { number, holderName } = JSON.parse(plain!) as { number: string; holderName: string };
    await dispatch(
      customersApi.endpoints.updateCustomerAccount.initiate(
        { id: customerId, accountId, body: { version, number, holderName } },
        { track: false },
      ),
    ).unwrap();
  };
}

/** 주민번호 13자리를 새 DEK로 암호화해 담당 설계사(소유자)의 active 기기 전부에 래핑 */
export function writeRrn(
  customerId: string,
  ownerUserId: string,
  version: number,
  rrn: string,
): Flow<{ version: number }> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const rk = await dispatch(
      claimsApi.endpoints.recipientKeys.initiate({ ownerUserId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (!rk.generation || rk.keys.length === 0) throw new Error('담당 설계사의 기기 키가 없어 저장할 수 없습니다.');
    const { dataKey, envelopes } = await encryptFieldsForRecipients(
      { tenantId: s.me!.activeTenantId!, generation: rk.generation, recipients: rk.keys },
      [{ fieldTypeId: ENC_FIELD_TYPE_IDS.rrn, plaintext: rrn }],
    );
    if (!sameSessionOwner(s, selectSession(getState())))
      throw new Error('계정 또는 조직이 변경되어 저장을 중단했습니다.');
    return dispatch(
      customersApi.endpoints.putCustomerSensitive.initiate(
        { id: customerId, body: { version, dataKey, rrnEnc: envelopes[0]! } },
        { track: false },
      ),
    ).unwrap();
  };
}

/** 증권 파일(policy_certificate) 암호화 업로드 → 계약에 연결(FN-061) */
export function attachCertificate(
  policy: { id: string; version: number },
  ownerUserId: string,
  file: File,
): Flow<void> {
  return async (dispatch, getState) => {
    const owner = selectSession(getState());
    if (!(ATTACHMENT_MIMES as readonly string[]).includes(file.type))
      throw new Error('JPG·PNG 사진 또는 PDF만 올릴 수 있습니다.');
    // 서버 상한은 원본 20MB(봉투는 그 위에 따로 허용한다). 청구 첨부와 같은 기준
    if (file.size === 0 || file.size > ATTACHMENT_MAX_BYTES) throw new Error('파일 하나는 20MB까지 올릴 수 있습니다.');
    const fileId = await dispatch(
      uploadEncryptedFile(
        ownerUserId,
        'policy_certificate',
        file.type,
        new Uint8Array(await file.arrayBuffer()),
        '담당 설계사의 기기 키가 없어 올릴 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
        undefined,
        owner,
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

export interface ImportRow {
  /** 엑셀 행 번호(머리글 = 1행) */
  rowNumber: number;
  fields: CustomerFields;
  /** 주민등록번호 전체 열이 있으면 13자리(이 기기에서 암호화해 따로 저장한다) */
  rrn: string | null;
}
export type ImportOutcome =
  | { rowNumber: number; status: 'created'; customerId: string; note: string | null }
  | { rowNumber: number; status: 'duplicate' }
  | { rowNumber: number; status: 'failed'; message: string };

/**
 * 엑셀 일괄 등록(F04): 검증을 통과한 행을 한 명씩 등록한다(서버가 행마다 같은 검증·중복 확인을 다시 한다).
 * 중복 후보는 allowDuplicate 가 아니면 건너뛴다. 한 행이 실패해도 나머지는 이어 간다.
 */
export function importCustomers(
  rows: readonly ImportRow[],
  opts: { allowDuplicate: boolean; onProgress?: (done: number) => void },
): Flow<ImportOutcome[]> {
  return async (dispatch, getState) => {
    const owner = selectSession(getState());
    const changed = () => !owner.me?.activeTenantId || !sameSessionOwner(owner, selectSession(getState()));
    const reason = '계정 또는 조직이 변경되어 등록을 중단했습니다.';
    const out: ImportOutcome[] = [];
    for (const r of rows) {
      if (changed()) {
        for (const rest of rows.slice(out.length))
          out.push({ rowNumber: rest.rowNumber, status: 'failed', message: reason });
        break;
      }
      try {
        const c = await dispatch(
          customersApi.endpoints.createCustomer.initiate(
            {
              body: {
                id: newCustomerId(),
                fields: r.fields as unknown as Record<string, unknown>,
                allowDuplicate: opts.allowDuplicate,
                createdVia: 'excel',
              },
            },
            { track: false },
          ),
        ).unwrap();
        let note: string | null = null;
        if (r.rrn && changed()) note = '주민등록번호는 저장하지 못했습니다. ' + reason;
        else if (r.rrn)
          try {
            await dispatch(writeRrn(c.id, c.ownerUserId, c.version, r.rrn));
          } catch (e) {
            note = `주민등록번호는 저장하지 못했습니다(${errorOf(e).message})`;
          }
        out.push({ rowNumber: r.rowNumber, status: 'created', customerId: c.id, note });
      } catch (e) {
        const err = errorOf(e);
        out.push(
          err.code === 'duplicate_candidates'
            ? { rowNumber: r.rowNumber, status: 'duplicate' }
            : { rowNumber: r.rowNumber, status: 'failed', message: err.message },
        );
      }
      opts.onProgress?.(out.length);
    }
    return out;
  };
}
