// 청구의 여러 단계 흐름(암호화 → 파일 등록 → 암호문 업로드 → 연결). redux-thunk로 store의 dispatch·getState를 쓴다(UI 비의존).
// 서버·저장소에는 암호문만 간다. 사용 키는 청구 담당 설계사 기기 전부에 래핑한다.
// 민감 템플릿 값(D-053 T2-1): 저장·불러오기 모두 여기서 암복호화하고, 평문은 호출한 화면의 상태로만 돌려준다(요청은 track:false).
import { CryptoCoreError } from '@inzent/crypto-core';
import { ENC_FIELD_TYPE_IDS, type ClaimTemplate, type InsuranceLine } from '@inzent/shared';
import {
  createFieldCrypto,
  decryptEnvelopes,
  encryptBytesForRecipients,
  encryptFieldsForRecipients,
  envelopeBytes,
  envelopeDekId,
  keystore,
  sha256Hex,
  type WrapForDevice,
} from '../../platform/keystore';
import { errorOf } from '../../platform/api/errors';
import { sameSessionOwner, selectSession, type SessionData } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { claimsApi } from './api';
import { claimPdfApi } from './pdf/api';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MIMES, pagesOf } from './model/attachments';
import type { AddInPersonSignatureApiArg } from '../../platform/api/generated';
import type { SaveImpact } from './model/contentChange';
import type { Values } from './model/formState';
import { decodeSensitiveValues, encodeSensitiveValues, sensitiveChange } from './model/sensitiveValues';
import type { AttachmentKind, ClaimContent, ClaimDetail } from './model/types';

type PartyRole = AddInPersonSignatureApiArg['body']['partyRole'];

type FilePurpose =
  'policy_certificate' | 'claim_attachment' | 'consent_evidence' | 'signature_image' | 'unclaimed_decisions';

/**
 * bytes를 담당 설계사 기기 키로 암호화해 파일로 등록하고 암호문을 올린다. 파일 id를 돌려준다.
 * owner: 호출한 흐름이 시작할 때의 세션(파일을 읽는 동안 조직을 바꿨으면 새 조직에 올리지 않게). 없으면 지금 세션
 */
export function uploadEncryptedFile(
  ownerUserId: string,
  purpose: FilePurpose,
  mime: string,
  bytes: Uint8Array,
  noKeyMessage: string,
  pageCount?: number,
  owner?: SessionData,
): Flow<string> {
  return async (dispatch, getState) => {
    const session = owner ?? selectSession(getState());
    if (!sameSessionOwner(session, selectSession(getState())))
      throw new Error('계정 또는 조직이 변경되어 파일 등록을 중단했습니다.');
    const tenantId = session.me!.activeTenantId!;
    const rk = await dispatch(
      claimsApi.endpoints.recipientKeys.initiate({ ownerUserId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (!rk.generation || rk.keys.length === 0) throw new Error(noKeyMessage);
    const { dataKey, envelopes } = await encryptBytesForRecipients(
      { tenantId, generation: rk.generation, recipients: rk.keys },
      [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes }],
    );
    const cipher = envelopeBytes(envelopes[0]!);
    const sha256Cipher = await sha256Hex(cipher);
    if (!sameSessionOwner(session, selectSession(getState())))
      throw new Error('계정 또는 조직이 변경되어 파일 등록을 중단했습니다.');
    const f = await dispatch(
      claimsApi.endpoints.registerFile.initiate(
        {
          body: {
            purpose,
            mime,
            sizeBytes: bytes.length,
            cipherBytes: cipher.length,
            sha256Cipher,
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

/** 사진·PDF 첨부: 검증 → 암호화 업로드 → 청구에 연결(갱신된 첨부 목록은 리듀서가 캐시에 반영). replacesAttachmentId면 그 첨부를 같은 자리에서 바꾼다(FN-057 재입력) */
export function uploadAttachment(
  claim: ClaimDetail,
  file: File,
  kind: AttachmentKind,
  imageMode: 'original' | 'scan',
  replacesAttachmentId?: string,
): Flow<void> {
  return async (dispatch, getState) => {
    const owner = selectSession(getState());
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
        owner,
      ),
    );
    await dispatch(
      claimsApi.endpoints.addAttachment.initiate(
        { id: claim.id, body: { fileId, kind, imageMode, pageCount, replacesAttachmentId } },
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

/**
 * 저장된 민감 값을 이 기기에서 풀 수 없다고 확정된 경우: 서버가 이 기기 앞 래핑본을 주지 않았다(복구 불가 건너뛰기(D-055) 뒤 새 기기 등).
 * 화면은 이것만 재입력 안내 대상으로 본다(FN-058, 검토 M2). 원인 원문은 싣지 않고 비민감 분류 코드만 둔다(검토 I1).
 */
export class ClaimSensitiveUnreadableError extends Error {
  readonly code = 'NO_WRAP';
  constructor() {
    super('이 기기에서 저장된 민감 항목을 열 수 없습니다. [NO_WRAP]');
    this.name = 'ClaimSensitiveUnreadableError';
  }
}

/**
 * 복호화 중 그 밖의 실패(봉투 형식, 이 기기 키 저장소(IndexedDB) 읽기·unwrap·복호화 오류 등). 일시적일 수 있어 재시도를 안내한다.
 * 원 예외는 버리고(평문·키 정보가 섞이지 않게) 분류 코드만 남긴다(검토 I1).
 */
export class ClaimSensitiveDecryptError extends Error {
  /** persistent = 이 기기 키로 암호 검증이 실패(손상된 래핑본·암호문으로 추정). WebCrypto 일시 오류와 완전히 가르지는 못해 화면이 이어서 2회를 요구한다. 그 밖은 false(검토 L4) */
  constructor(
    readonly code: 'BAD_ENVELOPE' | 'DECRYPT_FAILED' | 'DEVICE_MISMATCH',
    readonly persistent = false,
  ) {
    super(
      code === 'DEVICE_MISMATCH'
        ? '이 브라우저에 저장된 키가 지금 로그인한 기기의 것이 아닙니다. 보안 > 내 기기에서 이 기기를 다시 연결해 주세요. [DEVICE_MISMATCH]'
        : `민감 항목을 이 기기에서 여는 중 문제가 생겼습니다. 잠시 뒤 다시 열어 주세요. [${code}]`,
    );
    this.name = 'ClaimSensitiveDecryptError';
  }
}

/** 청구 민감 값 불러오기: 암호문·이 기기 래핑본(기기 + 최근 MFA) → 이 기기에서 복호화. 없으면 {} */
export function readClaimSensitiveValues(claimId: string, template: ClaimTemplate): Flow<Values> {
  return async (dispatch) => (await dispatch(readClaimSensitiveForDocument(claimId, template))).values;
}

/**
 * 문서 생성용(D-053 T2-4): 민감 값 복호화 + 서명 commitment 대조. commitmentVerified = 살아 있는 서명이 1건 이상이고
 * 모두 지금 복호화한 암호문의 sha256(값이 없으면 null)과 같다(0023: commitment = 서명 시점 values_enc 해시).
 * 전제(검토 I1): 서버가 valuesEnc와 commitment를 함께 주므로 정직한 서버·DB 0023 불변식을 다시 확인하는 일관성 검사다.
 * signatureIds = 대조한 서명 id(문서에 넣는 서명 집합과 같아야 한다, 검토 L3).
 */
export function readClaimSensitiveForDocument(
  claimId: string,
  template: ClaimTemplate,
): Flow<{ values: Values; commitmentVerified: boolean; signatureIds: string[] }> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const r = await dispatch(
      claimsApi.endpoints.getClaimSensitiveValues.initiate({ id: claimId }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    // 봉투 형식 오류는 원문 예외 대신 분류 코드로(검토 I7)
    let hash: string | null = null;
    let dekId = '';
    try {
      if (r.valuesEnc) {
        hash = await sha256Hex(envelopeBytes(r.valuesEnc));
        dekId = envelopeDekId(r.valuesEnc);
      }
    } catch {
      // 해시 일시 오류·새 봉투 형식(앱이 오래됨)일 수 있어 손상으로 단정하지 않는다(L4 검토 M2)
      throw new ClaimSensitiveDecryptError('BAD_ENVELOPE');
    }
    const sigs = r.signatures ?? [];
    const commitmentVerified = sigs.length > 0 && sigs.every((x) => x.commitmentSha256 === hash);
    const signatureIds = sigs.map((x) => x.id);
    if (!r.valuesEnc) return { values: {}, commitmentVerified, signatureIds };
    // 래핑본 없음만 "이 기기에서 열 수 없음"으로 확정한다(decryptEnvelopes와 같은 대조)
    if (!r.wraps.some((w) => w.dataKeyId.toLowerCase() === dekId)) throw new ClaimSensitiveUnreadableError();
    let plain: string | undefined;
    try {
      [plain] = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], [
        { fieldTypeId: ENC_FIELD_TYPE_IDS.claim_values, envelope: r.valuesEnc },
      ]);
    } catch (e) {
      if (!(e instanceof CryptoCoreError) || (e.code !== 'UNWRAP_FAILED' && e.code !== 'DECRYPT_FAILED'))
        throw new ClaimSensitiveDecryptError('DECRYPT_FAILED');
      // 이 브라우저의 키가 이 세션의 기기 것이 아니면 정상 사본도 풀리지 않는다 → 손상이 아니다(L4 검토 M1)
      const local = await keystore.load(s.me!.user.id).catch(() => null);
      if (!local || local.deviceId !== s.me!.security.sessionDeviceId)
        throw new ClaimSensitiveDecryptError('DEVICE_MISMATCH');
      throw new ClaimSensitiveDecryptError('DECRYPT_FAILED', true);
    }
    return { values: decodeSensitiveValues(template, plain!), commitmentVerified, signatureIds };
  };
}

/**
 * 저장 직전 영향 조회(검토 M1·L1): 살아 있는 서명 수와(withLinks면) 열린 서명 링크 수를 캐시가 아니라 서버에서 다시 받는다.
 * 받지 못하면 null(화면은 "있을 수 있음"으로 확인을 띄운다). 링크는 pending·opened를 모두 센다(0024는 만료와 무관하게 회수한다. 기기 시계로 만료를 판정하지 않는다, 검토 I10).
 */
export function claimSaveImpact(claimId: string, withLinks: boolean): Flow<SaveImpact> {
  return async (dispatch) => {
    const opts = { subscribe: false, forceRefetch: true } as const;
    const [signatures, openLinks] = await Promise.all([
      orNull(
        dispatch(claimsApi.endpoints.listSignatures.initiate({ id: claimId }, opts)),
        (r) => r.items.filter((x) => !x.invalidatedAt).length,
      ),
      withLinks
        ? orNull(
            dispatch(claimsApi.endpoints.listSigningLinks.initiate({ id: claimId }, opts)),
            (r) => r.items.filter((x) => x.status === 'pending' || x.status === 'opened').length,
          )
        : 0,
    ]);
    return { signatures, openLinks };
  };
}

/** 영향 조회 제한 시간(ms, 검토 I8). 테스트에서 줄인다 */
export const impactTimeout = { ms: 10_000 };

/** 조회가 실패하거나 제한 시간 안에 오지 않으면 요청을 끊고 null */
async function orNull<T>(
  req: { unwrap(): Promise<T>; abort(): void },
  count: (r: T) => number,
): Promise<number | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      req.abort();
      resolve(null);
    }, impactTimeout.ms);
  });
  try {
    return await Promise.race([req.unwrap().then(count), late]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface SaveClaimInput {
  /** 있으면 수정(version 필수), 없으면 작성 */
  id?: string;
  version?: number;
  line: InsuranceLine;
  templateVersion?: number;
  /** 민감 값 DEK를 래핑할 청구 소유 planner(작성이면 나) */
  ownerUserId: string;
  /** 비민감 내용(values는 비민감만) */
  content: ClaimContent;
  /** 민감 값: current = 화면 값, original = 불러온 값(새 청구 {}). 생략 = 잠김(보내지 않음) */
  sensitive?: { current: Values; original: Values };
}

/** 저장 결과. 수정이면 effects = 실제로 무효가 된 서명·회수된 링크 수(검토 I9) */
export type SavedClaim = ClaimDetail & { effects?: { invalidatedSignatures: number; revokedLinks: number } };

/** 청구 저장: 민감 값이 바뀌었으면 새 DEK로 암호화(valuesEnc)해 같은 요청으로. 바뀌지 않았으면 보내지 않는다(서명 유지) */
export function saveClaim(i: SaveClaimInput): Flow<SavedClaim> {
  return async (dispatch, getState) => {
    const session = selectSession(getState());
    const change = i.sensitive ? sensitiveChange(i.sensitive.current, i.sensitive.original) : undefined;
    let enc: Pick<ClaimContent, 'valuesEnc' | 'dataKey'> = {};
    if (change === null) enc = { valuesEnc: null };
    else if (change) {
      const rk = await dispatch(
        claimsApi.endpoints.recipientKeys.initiate(
          { ownerUserId: i.ownerUserId },
          { subscribe: false, forceRefetch: true },
        ),
      ).unwrap();
      if (!rk.generation || rk.keys.length === 0)
        throw new Error(
          '담당 설계사의 기기 키가 없어 민감 항목을 암호화해 저장할 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
        );
      const { dataKey, envelopes } = await encryptFieldsForRecipients(
        { tenantId: session.me!.activeTenantId!, generation: rk.generation, recipients: rk.keys },
        [{ fieldTypeId: ENC_FIELD_TYPE_IDS.claim_values, plaintext: encodeSensitiveValues(change) }],
      );
      enc = { valuesEnc: envelopes[0]!, dataKey };
    }
    if (!sameSessionOwner(session, selectSession(getState())))
      throw new Error('계정 또는 조직이 변경되어 청구 저장을 중단했습니다.');
    const body = { ...i.content, ...enc };
    return i.id
      ? dispatch(
          claimsApi.endpoints.updateClaim.initiate(
            { id: i.id, body: { ...body, version: i.version! } },
            { track: false },
          ),
        ).unwrap()
      : dispatch(
          claimsApi.endpoints.createClaim.initiate(
            { body: { ...body, line: i.line, templateVersion: i.templateVersion } },
            { track: false },
          ),
        ).unwrap();
  };
}

/** 선택 뒤 바뀌거나 삭제된 계좌는 최신 고객 목록에서 다시 확인한다. 기기 복호화는 이전 전 계좌에만 필요하다. */
export function readCustomerAccountForPayout(customerId: string, accountId: string): Flow<Values> {
  return async (dispatch, getState) => {
    const s = selectSession(getState());
    const checkSession = () => {
      if (!sameSessionOwner(s, selectSession(getState())))
        throw new Error('계정 또는 조직이 변경되어 계좌 불러오기를 중단했습니다.');
    };
    const current = async () => {
      const { items } = await dispatch(
        claimsApi.endpoints.listCustomerAccounts.initiate({ id: customerId }, { subscribe: false, forceRefetch: true }),
      ).unwrap();
      checkSession();
      const account = items.find((a) => a.id === accountId);
      if (!account) throw new Error('고객 계좌를 찾을 수 없습니다.');
      return account;
    };
    const plainAccount = (account: Awaited<ReturnType<typeof current>>) => {
      if (!account.number || !account.holderName) throw new Error('계좌번호와 예금주를 확인해 주세요.');
      return {
        payout_bank: account.bankName,
        payout_account_number: account.number,
        payout_account_holder: account.holderName,
      };
    };
    const account = await current();
    if (!account.encrypted) return plainAccount(account);
    const bankName = account.bankName;
    const r = await dispatch(
      claimsApi.endpoints.getCustomerAccountSensitive.initiate(
        { id: customerId, accountId },
        { subscribe: false, forceRefetch: true },
      ),
    )
      .unwrap()
      .catch((err: unknown) => {
        if (errorOf(err).status !== 404) throw err;
        return null;
      });
    checkSession();
    // 목록 조회 직후 다른 탭에서 이전을 끝내면 옛 암호문이 이미 지워졌다.
    if (!r) return plainAccount(await current());
    const [plain] = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], [
      { fieldTypeId: ENC_FIELD_TYPE_IDS.bank_account, envelope: r.accountEnc },
    ]);
    checkSession();
    const a = JSON.parse(plain!) as { number: string; holderName: string };
    return { payout_bank: bankName, payout_account_number: a.number, payout_account_holder: a.holderName };
  };
}

// 암호화 파일 열기: 이 기기 키로 복호화해 바이트를 돌려준다(청구서 PDF·증권 파일 등). 평문은 호출자의 지역 변수에만 두고 store·캐시에 넣지 않는다.
// 파일 키는 민감 응답이라 keepUnusedDataFor 0, 암호문은 track:false 변이로 받아 mutations에 남지 않는다. 최근 MFA(step-up)는 호출 전에 확보한다.
export function openEncryptedFile(fileId: string): Flow<Uint8Array> {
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
