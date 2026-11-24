// 청구의 여러 단계 흐름(암호화 → 파일 등록 → 암호문 업로드 → 연결). redux-thunk로 store의 dispatch·getState를 쓴다(UI 비의존).
// 서버·저장소에는 암호문만 간다. 사용 키는 청구 담당 설계사 기기 전부에 래핑한다.
// 민감 템플릿 값(D-053 T2-1): 저장·불러오기 모두 여기서 암복호화하고, 평문은 호출한 화면의 상태로만 돌려준다(요청은 track:false).
import { ENC_FIELD_TYPE_IDS, type ClaimTemplate, type InsuranceLine } from '@bozone/shared';
import {
  decryptEnvelopes,
  encryptBytesForRecipients,
  encryptFieldsForRecipients,
  envelopeBytes,
  sha256Hex,
  type WrapForDevice,
} from '../../platform/keystore';
import { selectSession } from '../../state/sessionSlice';
import type { Flow } from '../../state/store';
import { claimsApi } from './api';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MIMES, pagesOf } from './model/attachments';
import type { AddInPersonSignatureApiArg } from '../../platform/api/generated';
import type { Values } from './model/formState';
import { decodeSensitiveValues, encodeSensitiveValues, sensitiveChange } from './model/sensitiveValues';
import type { AttachmentKind, ClaimContent, ClaimDetail } from './model/types';

type PartyRole = AddInPersonSignatureApiArg['body']['partyRole'];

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

/**
 * 저장된 민감 값을 이 기기에서 풀 수 없다(이 기기 앞 래핑본 없음 — 복구 불가 건너뛰기(D-055) 뒤 새 기기 등 — 또는 이 기기 키 분실·손상).
 * 서버 응답 오류(권한·MFA 등)와 구분해 화면이 재입력을 안내한다(FN-058).
 */
export class ClaimSensitiveUnreadableError extends Error {
  constructor() {
    super('이 기기에서 저장된 민감 항목을 열 수 없습니다.');
    this.name = 'ClaimSensitiveUnreadableError';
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
    const hash = r.valuesEnc ? await sha256Hex(envelopeBytes(r.valuesEnc)) : null;
    const sigs = r.signatures ?? [];
    const commitmentVerified = sigs.length > 0 && sigs.every((x) => x.commitmentSha256 === hash);
    const signatureIds = sigs.map((x) => x.id);
    if (!r.valuesEnc) return { values: {}, commitmentVerified, signatureIds };
    let plain: string | undefined;
    try {
      [plain] = await decryptEnvelopes(s.me!.user.id, s.me!.activeTenantId!, r.wraps as WrapForDevice[], [
        { fieldTypeId: ENC_FIELD_TYPE_IDS.claim_values, envelope: r.valuesEnc },
      ]);
    } catch {
      throw new ClaimSensitiveUnreadableError();
    }
    return { values: decodeSensitiveValues(template, plain!), commitmentVerified, signatureIds };
  };
}

export interface SaveClaimInput {
  /** 있으면 수정(version 필수), 없으면 작성 */
  id?: string;
  version?: number;
  line: InsuranceLine;
  /** 민감 값 DEK를 래핑할 청구 소유 planner(작성이면 나) */
  ownerUserId: string;
  /** 비민감 내용(values는 비민감만) */
  content: ClaimContent;
  /** 민감 값: current = 화면 값, original = 불러온 값(새 청구 {}). 생략 = 잠김(보내지 않음) */
  sensitive?: { current: Values; original: Values };
}

/** 청구 저장: 민감 값이 바뀌었으면 새 DEK로 암호화(valuesEnc)해 같은 요청으로. 바뀌지 않았으면 보내지 않는다(서명 유지) */
export function saveClaim(i: SaveClaimInput): Flow<ClaimDetail> {
  return async (dispatch, getState) => {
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
        { tenantId: selectSession(getState()).me!.activeTenantId!, generation: rk.generation, recipients: rk.keys },
        [{ fieldTypeId: ENC_FIELD_TYPE_IDS.claim_values, plaintext: encodeSensitiveValues(change) }],
      );
      enc = { valuesEnc: envelopes[0]!, dataKey };
    }
    const body = { ...i.content, ...enc };
    return i.id
      ? dispatch(
          claimsApi.endpoints.updateClaim.initiate(
            { id: i.id, body: { ...body, version: i.version! } },
            { track: false },
          ),
        ).unwrap()
      : dispatch(
          claimsApi.endpoints.createClaim.initiate({ body: { ...body, line: i.line } }, { track: false }),
        ).unwrap();
  };
}
