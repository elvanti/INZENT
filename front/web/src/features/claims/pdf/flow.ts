// 청구 PDF 조립(D-053 T2-4, FN-040, N28 A 브라우저 생성). redux-thunk 흐름이라 UI 비의존이다.
// 이 기기에서 복호화(민감 값·서명 이미지·첨부) → front/pdf로 자체 서식 오버레이 + 첨부 병합(보험사별 1부) → 평문 sha256 →
// 새 DEK 하나로 묶음들을 암호화(담당 설계사 기기 전부에 래핑) → 문서 등록 → 암호문 업로드 → document_ready.
// 서버로 가는 것은 암호문·해시·쪽수·크기뿐이다(D-024, G5). 평문(값·첨부·PDF)은 이 함수의 지역 변수에만 있고 store·캐시·로그에 넣지 않는다.
// 읽는 것은 청구 스냅숏뿐이다(0024 검토 M1): claim·서명·첨부 행과 values_enc, 그 파일들. 고객·계좌 등 원본 레코드는 읽지 않고, 첨부 행도 쓰지 않는다.
// 요청은 모두 track:false(mutations에 남기지 않음), 민감 응답(sensitive-values·파일 키)은 keepUnusedDataFor 0(platform/api/sensitive.ts).
import { assembleBundle, blankForm } from '@bozone/pdf';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import {
  createFieldCrypto,
  encryptBytesForRecipients,
  envelopeBytes,
  keystore,
  sha256Hex,
} from '../../../platform/keystore';
import { selectSession } from '../../../state/sessionSlice';
import type { Flow } from '../../../state/store';
import { PARTY_ROLE_LABELS } from '../../sign';
import { claimsApi } from '../api';
import { readClaimSensitiveForDocument } from '../flows';
import { TEMPLATES } from '../model/templates';
import type { ClaimDetail } from '../model/types';
import { claimPdfApi } from './api';
import { claimFormRows, layoutClaimForm } from './model';

/** 서버 상한(registerClaimDocuments cipherBytes·파일 본문 20MB, pageCount 200) */
export const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;
export const DOCUMENT_MAX_PAGES = 200;

export interface ClaimDocumentsResult {
  status: string;
  documents: { targetSeq: number; pageCount: number; sizeBytes: number }[];
  /** 단계별 시간(ms): 복호화(값·서명·첨부), 조립(보험사 전부), 암호화·업로드·document_ready */
  timings: { decrypt: number; assemble: number; upload: number; total: number };
}

const now = () => performance.now();

/** 파일 하나: 이 기기 앞 래핑본(기기 + 최근 MFA) + 암호문 → 이 기기에서 복호화한 바이트 */
function openFile(fileId: string): Flow<Uint8Array> {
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

/**
 * 서명이 끝난(signed) 청구의 보험사별 전송 묶음(fax_bundle)을 만들어 암호화 저장하고 document_ready로 바꾼다.
 * 호출 전에 2단계 인증(step-up)을 마쳐야 한다(서버가 최근 MFA·이 세션 기기를 요구).
 */
export function generateClaimDocuments(
  claim: ClaimDetail,
  loadFont: () => Promise<Uint8Array>,
): Flow<ClaimDocumentsResult> {
  return async (dispatch, getState) => {
    const t0 = now();
    const me = selectSession(getState()).me!;
    if (claim.status !== 'signed') throw new Error('서명이 끝난 청구만 청구서 PDF를 만들 수 있습니다.');
    if (claim.targets.length === 0) throw new Error('청구할 보험사를 먼저 골라 주세요.');
    if (claim.ownerUserId !== me.user.id)
      throw new Error('담당 설계사만 청구서를 만들 수 있습니다. 담당 설계사의 기기에서 만들어 주세요.');
    if (!me.security.sessionDeviceId) throw new Error('이 기기의 암호 키를 먼저 등록해 주세요.');
    const template = TEMPLATES.filter((x) => x.template.line === claim.line).sort(
      (a, b) => b.template.version - a.template.version,
    )[0]?.template;
    if (!template) throw new Error('이 보험 종류의 청구 양식이 없습니다.');

    // 1) 복호화: 민감 값(+ 서명 commitment 대조), 서명 이미지, 첨부
    const sensitive = await dispatch(readClaimSensitiveForDocument(claim.id, template));
    if (claim.signMode === 'untact' && !sensitive.commitmentVerified)
      throw new Error('서명한 뒤 청구 내용이 바뀌어 서명과 맞지 않습니다. 서명을 다시 받아 주세요.');
    const sigList = await dispatch(
      claimsApi.endpoints.listSignatures.initiate({ id: claim.id }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const signatures = [];
    for (const s of sigList.items.filter((x) => !x.invalidatedAt))
      signatures.push({
        label: `${PARTY_ROLE_LABELS[s.partyRole] ?? s.partyRole} · ${s.signerName}`,
        png: await dispatch(openFile(s.imageFileId)),
      });
    const attList = await dispatch(
      claimsApi.endpoints.listAttachments.initiate({ id: claim.id }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const attachments: Uint8Array[] = [];
    for (const a of [...attList.items].sort((x, y) => x.pageOrder - y.pageOrder))
      attachments.push(await dispatch(openFile(a.fileId)));
    const font = await loadFont();
    const t1 = now();

    // 2) 보험사별 조립(수신처 표시만 다르다)
    const rows = claimFormRows(claim, template, { ...claim.values, ...sensitive.values }, attList.totalPages);
    const bundles = [];
    for (const target of claim.targets) {
      const insurer = target.insurerName ?? `보험사 ${target.insurerId}`;
      const layout = layoutClaimForm({
        title: template.title,
        subtitle: `수신: ${insurer}${target.isGroupInsurance ? '(단체보험)' : ''} · 청구 ${claim.claimNo}번`,
        rows,
        signatures,
        footer: `청구 ${claim.claimNo}번 · ${insurer}`,
      });
      const r = await assembleBundle({
        form: { template: await blankForm(layout.pages, layout.boxes), font, fields: layout.fields },
        attachments,
        meta: { title: `청구 ${claim.claimNo}번` },
      });
      if (r.overflow.length)
        throw new Error(
          `칸을 넘는 항목이 있어 청구서를 만들 수 없습니다: ${[...new Set(r.overflow.map((i) => layout.labels[i]))].join(', ')}`,
        );
      if (r.pageCount > DOCUMENT_MAX_PAGES)
        throw new Error(`청구서가 ${DOCUMENT_MAX_PAGES}쪽을 넘습니다(${r.pageCount}쪽). 첨부를 줄여 주세요.`);
      bundles.push({ seq: target.seq, bytes: r.bytes, pageCount: r.pageCount, pdfSha256: await sha256Hex(r.bytes) });
    }
    const t2 = now();

    // 3) 새 DEK로 암호화(담당 설계사 기기 전부) → 문서 등록 → 암호문 업로드 → document_ready
    const rk = await dispatch(
      claimsApi.endpoints.recipientKeys.initiate(
        { ownerUserId: claim.ownerUserId },
        { subscribe: false, forceRefetch: true },
      ),
    ).unwrap();
    if (!rk.generation || rk.keys.length === 0)
      throw new Error(
        '담당 설계사의 기기 키가 없어 청구서를 암호화할 수 없습니다. 보안 설정에서 기기를 등록해 주세요.',
      );
    const { dataKey, envelopes } = await encryptBytesForRecipients(
      { tenantId: me.activeTenantId!, generation: rk.generation, recipients: rk.keys },
      bundles.map((b) => ({ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: b.bytes })),
    );
    const ciphers = envelopes.map(envelopeBytes);
    if (ciphers.some((c) => c.length > DOCUMENT_MAX_BYTES))
      throw new Error('청구서 파일이 20MB를 넘습니다. 첨부를 줄이거나 낮은 해상도로 다시 올려 주세요.');
    const documents = [];
    for (const [i, b] of bundles.entries())
      documents.push({
        targetSeq: b.seq,
        kind: 'fax_bundle' as const,
        cipherBytes: ciphers[i]!.length,
        sizeBytes: b.bytes.length,
        sha256Cipher: await sha256Hex(ciphers[i]!),
        pdfSha256: b.pdfSha256,
        pageCount: b.pageCount,
        commitmentVerified: sensitive.commitmentVerified,
      });
    const reg = await dispatch(
      claimsApi.endpoints.registerClaimDocuments.initiate(
        { id: claim.id, body: { dataKey, documents } },
        { track: false },
      ),
    ).unwrap();
    for (const it of reg.items) {
      const i = bundles.findIndex((b) => b.seq === it.targetSeq);
      await dispatch(
        claimsApi.endpoints.uploadFileBytes.initiate({ id: it.fileId, bytes: ciphers[i]! }, { track: false }),
      ).unwrap();
    }
    const ready = await dispatch(
      claimsApi.endpoints.claimDocumentReady.initiate({ id: claim.id }, { track: false }),
    ).unwrap();
    dispatch(
      claimsApi.util.invalidateTags([
        { type: 'Claim', id: claim.id },
        { type: 'Claim', id: 'LIST' },
      ]),
    );
    const t3 = now();
    return {
      status: ready.status,
      documents: bundles.map((b) => ({ targetSeq: b.seq, pageCount: b.pageCount, sizeBytes: b.bytes.length })),
      timings: { decrypt: t1 - t0, assemble: t2 - t1, upload: t3 - t2, total: t3 - t0 },
    };
  };
}
