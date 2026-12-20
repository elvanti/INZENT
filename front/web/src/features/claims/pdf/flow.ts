// 청구 PDF 조립(D-053 T2-4, FN-040, N28 A 브라우저 생성). redux-thunk 흐름이라 UI 비의존이다.
// 이 기기에서 복호화(민감 값·서명 이미지·첨부) → front/pdf로 자체 서식 오버레이 + 첨부 병합(보험사별 1부) → 평문 sha256 →
// 새 DEK 하나로 묶음들을 암호화(담당 설계사 기기 전부에 래핑) → 문서 등록 → 암호문 업로드 → document_ready.
// 서버로 가는 것은 암호문·해시·쪽수·크기뿐이다(D-024, G5). 평문(값·첨부·PDF)은 이 함수의 지역 변수에만 있고 store·캐시·로그에 넣지 않는다.
// 읽는 것은 청구 스냅숏뿐이다(0024 검토 M1): claim·서명·첨부 행과 values_enc, 그 파일들. 고객·계좌 등 원본 레코드는 읽지 않고, 첨부 행도 쓰지 않는다.
// 요청은 모두 track:false(mutations에 남기지 않음), 민감 응답(sensitive-values·파일 키)은 keepUnusedDataFor 0(platform/api/sensitive.ts).
import { assembleBundle, blankForm, renderOverlay } from '@inzent/pdf';
import { ENC_FIELD_TYPE_IDS, rowsText } from '@inzent/shared';
import {
  createFieldCrypto,
  decryptEnvelopes,
  type WrapForDevice,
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
import { claimSignaturePlan } from '../model/signatures';
import { SupplementRequired, SignaturesMissing } from './review';
import { pinnedTemplate } from '../model/templates';
import type { ClaimDetail } from '../model/types';
import { claimPdfApi } from './api';
import { buildBaseOverlay, type OverlayIdentity } from './baseOverlay';
import { claimFormRows, layoutClaimForm, pngSize, type FormSignature } from './model';

/** 서버 상한(registerClaimDocuments cipherBytes·파일 본문 20MB, pageCount 200) */
const DOCUMENT_MAX_BYTES = 20 * 1024 * 1024;
const DOCUMENT_MAX_PAGES = 200;
/** 서명 PNG 상한(검토 L2): 비대면 서명 이미지는 고객이 올리므로 디코드(embedPng) 전에 IHDR 치수·바이트를 본다 */
const SIGNATURE_MAX_SIDE = 4000;
const SIGNATURE_MAX_BYTES = 2 * 1024 * 1024;

export interface GenerateOptions {
  loadFont: () => Promise<Uint8Array>;
  /** 확인한 청구 버전·대상·누락 행 묶음에만 별지 첨부를 허용한다. */
  confirmedSupplement?: string;
  /** 테스트용 상한 덮어쓰기(기본 = 서버 상한) */
  maxBytes?: number;
  maxPages?: number;
}

export interface ClaimDocumentsResult {
  status: string;
  documents: { targetSeq: number; pageCount: number; sizeBytes: number }[];
  /** 단계별 시간(ms): 복호화(값·서명·첨부), 보험사별 조립·암호화·업로드 합, 전체 */
  timings: { decrypt: number; perTarget: number; total: number };
}

const now = () => performance.now();

/**
 * 청구서에 신원(주민번호)을 찍을 역할 → 고객 id. 피보험자 당사자 행이 **아예 없을 때만** 청구의 피보험 고객으로 대신한다.
 * 행이 있는데 고객 연결이 없으면(이름을 고쳐 연결이 풀린 경우 등) 대신하지 않는다 — 찍히는 이름과 다른 사람의 주민번호가 들어간다.
 */
export function partyCustomerIds(
  items: readonly { role: string; customerId: string | null }[],
  insuredCustomerId: string | null,
): Map<string, string | null> {
  const roles = new Map(items.map((p) => [p.role, p.customerId]));
  if (!roles.has('insured') && insuredCustomerId) roles.set('insured', insuredCustomerId);
  return roles;
}

/**
 * 원본 청구서에 13자리를 찍지 못한 역할의 안내. 당사자를 직접 입력했으면 고객 기록과 이어지지 않아 주민번호를 가져올 수 없다 —
 * 그때 "고객 정보에서 입력"이라고 하면 이미 13자리를 넣은 사용자가 고칠 곳을 찾지 못한다
 */
export function rrnMissingMessage(
  insurer: string,
  roles: readonly string[],
  items: readonly { role: string; sameAsRole: string | null; customerId: string | null }[],
  insuredCustomerId: string | null,
  /** 13자리가 저장돼 있는데 이 기기에서 열지 못한 고객 */
  unreadable: ReadonlySet<string> = new Set(),
): string {
  const ids = partyCustomerIds(items, insuredCustomerId);
  const label = (r: string) => PARTY_ROLE_LABELS[r] ?? r;
  const target = (r: string) => items.find((x) => x.role === r)?.sameAsRole ?? r;
  const unique = [...new Set(roles)];
  const unlinked = unique.filter((r) => !ids.get(target(r)));
  const locked = unique.filter((r) => unreadable.has(ids.get(target(r)) ?? ''));
  const linked = unique.filter((r) => ids.get(target(r)) && !locked.includes(r));
  const parts: string[] = [];
  if (locked.length)
    parts.push(
      `${locked.map(label).join(', ')}의 주민번호는 저장돼 있지만 이 기기에서 열지 못했습니다. 다시 인증한 뒤 청구서를 만들어 주세요. 계속되면 보안 > 내 기기에서 이 기기가 등록돼 있는지 확인해 주세요.`,
    );
  if (unlinked.length)
    parts.push(
      `${unlinked.map(label).join(', ')}이(가) 등록 고객과 연결돼 있지 않아 주민번호를 가져올 수 없습니다. 청구 당사자에서 "피보험자와(과) 동일"로 고르거나, 그 칸을 비우고 "고객 정보로 빈 칸 채우기"를 눌러 주세요(이름을 직접 적으면 고객 연결이 풀립니다).`,
    );
  if (linked.length) parts.push(`${linked.map(label).join(', ')}: 고객 정보에서 주민번호 13자리를 입력·저장해 주세요.`);
  return `${insurer} 청구서에 주민번호 13자리가 필요합니다. ${parts.join(' ')}`;
}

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
 * 로그인할 때 2단계 인증을 한 세션과 등록 기기에서 만든다.
 * shown = 화면에 보이던 청구. 서버에서 새로 받은 스냅숏으로만 조립하고(검토 M1), 화면과 version이 다르면 중단한다(화면은 새 값으로 갱신된다).
 */
export function generateClaimDocuments(shown: ClaimDetail, opts: GenerateOptions): Flow<ClaimDocumentsResult> {
  return async (dispatch, getState) => {
    const t0 = now();
    const maxBytes = opts.maxBytes ?? DOCUMENT_MAX_BYTES;
    const maxPages = opts.maxPages ?? DOCUMENT_MAX_PAGES;
    const me = selectSession(getState()).me!;
    if (shown.ownerUserId !== me.user.id)
      throw new Error('담당 설계사만 청구서를 만들 수 있습니다. 담당 설계사의 기기에서 만들어 주세요.');
    if (!me.security.sessionDeviceId) throw new Error('이 기기의 암호 키를 먼저 등록해 주세요.');
    // 0) 새 스냅숏: 화면 캐시가 아니라 지금 서버의 청구(비민감 값·대상·피보험자·서명 방식·version)로 만든다
    const claim = await dispatch(
      claimsApi.endpoints.getClaim.initiate({ id: shown.id }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (claim.status !== 'signed')
      throw new Error('서명이 끝난 청구만 청구서 PDF를 만들 수 있습니다. 화면을 다시 확인해 주세요.');
    if (claim.version !== shown.version)
      throw new Error('청구가 바뀌었습니다. 바뀐 내용을 확인한 뒤 다시 만들어 주세요.');
    if (claim.ownerUserId !== me.user.id)
      throw new Error('담당 설계사만 청구서를 만들 수 있습니다. 담당 설계사의 기기에서 만들어 주세요.');
    if (claim.targets.length === 0) throw new Error('청구할 보험사를 먼저 골라 주세요.');
    const template = pinnedTemplate(claim)?.template;
    if (!template) throw new Error('새 버전 양식입니다. 화면을 새로고침해 주세요.');

    // 1) 첨부 쪽 수로 상한을 먼저 본다(복호화 전, 검토 L2). 청구서는 최소 1쪽
    const attList = await dispatch(
      claimsApi.endpoints.listAttachments.initiate({ id: claim.id }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    if (attList.totalPages + 1 > maxPages)
      throw new Error(`첨부가 ${attList.totalPages}쪽이라 청구서가 ${maxPages}쪽을 넘습니다. 첨부를 줄여 주세요.`);

    // 2) 복호화: 민감 값(+ 서명 commitment 대조), 서명 이미지, 첨부
    const sensitive = await dispatch(readClaimSensitiveForDocument(claim.id, template));
    if (claim.signMode === 'untact' && !sensitive.commitmentVerified)
      throw new Error('서명한 뒤 청구 내용이 바뀌어 서명과 맞지 않습니다. 서명을 다시 받아 주세요.');
    // 대면 청구의 불일치는 0008 기준(commitment_verified 필수는 비대면만)대로 막지 않고 commitmentVerified:false로 기록한다
    const sigList = await dispatch(
      claimsApi.endpoints.listSignatures.initiate({ id: claim.id }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const live = sigList.items.filter((x) => !x.invalidatedAt);
    const same = (a: string[], b: string[]) =>
      a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);
    if (
      !same(
        live.map((x) => x.id),
        sensitive.signatureIds,
      )
    )
      throw new Error('서명 목록이 바뀌었습니다. 화면을 다시 확인한 뒤 만들어 주세요.');
    const partyList = await dispatch(
      claimsApi.endpoints.listClaimParties.initiate({ id: claim.id }, { subscribe: false, forceRefetch: true }),
    ).unwrap();
    const partyItems = partyList.items;
    // 피보험자 당사자 행이 청구의 피보험 고객과 다르면(피보험자를 바꾼 옛 청구) 남의 이름·식별값이 양식에 들어간다
    const insuredParty = partyItems.find((p) => p.role === 'insured');
    if (insuredParty?.customerId && claim.insuredCustomerId && insuredParty.customerId !== claim.insuredCustomerId)
      throw new Error(
        '청구 당사자의 피보험자가 청구의 피보험자와 다릅니다. 내용 수정에서 청구 당사자를 다시 저장해 주세요.',
      );
    const plan = claimSignaturePlan(template, claim.values, claim.accidentType, partyList);
    const required = plan.roles.map((role) => live.find((s) => s.partyRole === role && s.method === claim.signMode));
    if (
      plan.conflict ||
      required.some((s) => !s) ||
      new Set(required.map((s) => s?.imageFileId)).size !== required.length ||
      (claim.signMode === 'untact' && plan.roles.some((role) => role !== 'insured'))
    )
      throw new SignaturesMissing();
    const signatures: FormSignature[] = [];
    /** 원본 양식 서명 칸용: 역할 → 서명 PNG */
    const signatureByRole: Record<string, Uint8Array> = {};
    for (const s of live) {
      const png = await dispatch(openFile(s.imageFileId));
      const size = pngSize(png);
      if (!size || png.length > SIGNATURE_MAX_BYTES || size.w > SIGNATURE_MAX_SIDE || size.h > SIGNATURE_MAX_SIDE)
        throw new Error('서명 이미지가 너무 크거나 올바르지 않습니다. 서명을 다시 받아 주세요.');
      signatures.push({ label: `${PARTY_ROLE_LABELS[s.partyRole] ?? s.partyRole} · ${s.signerName}`, png });
      signatureByRole[s.partyRole] = png;
    }
    const attachments: Uint8Array[] = [];
    for (const a of [...attList.items].sort((x, y) => x.pageOrder - y.pageOrder))
      attachments.push(await dispatch(openFile(a.fileId)));
    const font = await opts.loadFont();
    const allValues = { ...claim.values, ...sensitive.values };
    const rows = claimFormRows(claim, template, allValues, attList.totalPages);
    // 원본 양식(보험사별 게시 배치 + 서버의 원본 PDF): 대상마다 있으면 원본 위에, 없으면 자체 서식

    /** 등록 고객 신원(2026-11-28 사용자 결정): 생년월일·가린 주민번호는 고객 기록, 전체 주민번호는 저장돼 있고 이 기기에서 풀리면 */
    const identities = new Map<string, OverlayIdentity>();
    const unreadableRrn = new Set<string>();
    const identityOf = async (customerId: string): Promise<OverlayIdentity> => {
      if (!identities.has(customerId)) {
        const c = await dispatch(
          claimsApi.endpoints.getCustomer.initiate({ id: customerId }, { subscribe: false, forceRefetch: true }),
        ).unwrap();
        let rrn: string | null = c.rrnMasked || null;
        if (c.rrnStored) unreadableRrn.add(customerId);
        try {
          const s = await dispatch(
            claimsApi.endpoints.getCustomerSensitive.initiate(
              { id: customerId },
              { subscribe: false, forceRefetch: true },
            ),
          ).unwrap();
          if (s.rrnEnc) {
            const [plain] = await decryptEnvelopes(me.user.id, me.activeTenantId!, s.wraps as WrapForDevice[], [
              { fieldTypeId: ENC_FIELD_TYPE_IDS.rrn, envelope: s.rrnEnc },
            ]);
            if (plain && /^\d{13}$/.test(plain.replace(/\D/g, ''))) {
              rrn = plain;
              unreadableRrn.delete(customerId);
            }
          }
        } catch {
          // 전체 주민번호를 이 기기에서 풀 수 없으면 가린 형태(앞 6자리·뒷자리 첫 숫자)만
        }
        identities.set(customerId, { rrn, birthDate: c.birthDate });
      }
      return identities.get(customerId)!;
    };
    const identitiesFor = async (items: typeof partyItems) => {
      const out: Record<string, OverlayIdentity> = {};
      for (const [role, customerId] of partyCustomerIds(items, claim.insuredCustomerId))
        if (customerId) out[role] = await identityOf(customerId);
      return out;
    };
    const baseForms = new Map<string, { pdf: Uint8Array; fieldMap: Record<string, unknown>[] } | null>();
    const baseFormOf = async (layoutId: string | null) => {
      if (!layoutId) return null;
      if (!baseForms.has(layoutId)) {
        const l = await dispatch(
          claimsApi.endpoints.getClaimFormLayout.initiate({ id: layoutId }, { subscribe: false, forceRefetch: true }),
        ).unwrap();
        const pdf = l.basePdfAvailable
          ? envelopeBytes(
              await dispatch(claimPdfApi.endpoints.fetchFormPdf.initiate({ id: layoutId }, { track: false })).unwrap(),
            )
          : null;
        baseForms.set(layoutId, pdf ? { pdf, fieldMap: l.fieldMap } : null);
      }
      return baseForms.get(layoutId)!;
    };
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
    // 첫 문서를 등록하기 전에 모든 보험사 양식의 누락 여부를 확인한다.
    const originals = new Map<number, { pdf: Uint8Array; o: ReturnType<typeof buildBaseOverlay> }>();
    const notices: string[] = [];
    for (const target of claim.targets) {
      const insurer = target.insurerName ?? '보험사 ' + target.insurerId;
      const base = await baseFormOf(target.formLayoutId);

      if (base) {
        const o = buildBaseOverlay({
          fieldMap: base.fieldMap,
          template,
          values: allValues,
          parties: partyItems,
          identities: await identitiesFor(partyItems),
          insuredName: claim.insuredName,
          signatures: signatureByRole,
          accidentDate: claim.accidentDate,
          accidentType: claim.accidentType,
        });
        const noRrn = o.missing.filter((m) => /^party\.[a-z_]+\.rrn$/.test(m)).map((m) => m.split('.')[1]!);
        if (noRrn.length)
          throw new Error(rrnMissingMessage(insurer, noRrn, partyItems, claim.insuredCustomerId, unreadableRrn));

        if (o.missing.some((m) => m.endsWith('.signature'))) throw new SignaturesMissing();
        for (const row of o.droppedRows)
          notices.push(
            insurer + ' · ' + row.label + ' (' + (row.reason === 'full' ? '표에 빈 줄 부족' : '맞는 표 없음') + ')',
          );
        originals.set(target.seq, { pdf: base.pdf, o });
      }
    }
    const confirmation = JSON.stringify([
      claim.id,
      claim.version,
      claim.targets.map((t) => [t.seq, t.formLayoutId]),
      notices,
    ]);
    if (notices.length && opts.confirmedSupplement !== confirmation)
      throw new SupplementRequired(confirmation, notices);
    const generation = rk.generation;
    const t1 = now();

    // 3) 보험사마다: 조립 → 평문 해시 → 새 DEK로 암호화 → 문서 등록(version 대조) → 업로드. 한 부씩 처리하고 평문 참조를 놓아 메모리 최고치를 낮춘다(L2)
    const documents: ClaimDocumentsResult['documents'] = [];
    /** 한 부 조립 → 평문 해시 → 새 DEK로 암호화. 평문 PDF는 이 함수 안에서만 살아 있고 밖으로는 암호문 쪽 값만 나간다 */
    const sealOne = async (target: (typeof claim.targets)[number]) => {
      const insurer = target.insurerName ?? `보험사 ${target.insurerId}`;
      const original = originals.get(target.seq);
      if (original) {
        const { pdf, o } = original;
        let extras = attachments;
        if (o.droppedRows.length) {
          const supplement = layoutClaimForm({
            title: template.title + ' 별지',
            subtitle: insurer + ' · 청구 ' + claim.claimNo + '번',
            rows: [
              { label: '피보험자', value: claim.insuredName },
              ...o.droppedRows.map(({ key, index, label }) => {
                const field = template.fields.find((f) => f.key === key)!;
                const row = (allValues[key] as unknown[])[index];
                return { label, value: rowsText(field, [row]).replace(/^1[.] /, '') };
              }),
            ],
            signatures: [],
            footer: insurer + ' · 별지',
          });
          const extra = await renderOverlay({
            template: await blankForm(supplement.pages, supplement.boxes),
            font,
            fields: supplement.fields,
          });
          if (extra.overflow.length)
            throw new Error(insurer + ' 별지의 칸을 넘는 항목이 있습니다. 내용을 확인해 주세요.');
          extras = [extra.bytes, ...attachments];
        }
        const r = await assembleBundle({
          form: { template: pdf, font, fields: o.fields },
          attachments: extras,
          meta: { title: `청구 ${claim.claimNo}번` },
        });
        // 최소 글자 크기로 줄여도 칸을 넘으면 뒤 줄이 잘린다 — 잘린 채로 보내지 않는다
        if (r.overflow.length)
          throw new Error(
            `${insurer} 원본 청구서 칸을 넘는 항목이 있습니다: ${[...new Set(r.overflow.map((i) => o.labels[i] ?? String(i)))].join(', ')}. 내용을 줄여 주세요.`,
          );
        // 원본 양식 칸은 좁아 최소 글자 크기로 줄여 찍는다(넘침으로 막지 않음). 쪽 상한만 본다
        if (r.pageCount > maxPages)
          throw new Error(`청구서가 ${maxPages}쪽을 넘습니다(${r.pageCount}쪽). 첨부를 줄여 주세요.`);
        const { dataKey, envelopes } = await encryptBytesForRecipients(
          { tenantId: me.activeTenantId!, generation, recipients: rk.keys },
          [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: r.bytes }],
        );
        return {
          dataKey,
          envelope: envelopes[0]!,
          sizeBytes: r.bytes.length,
          pageCount: r.pageCount,
          pdfSha256: await sha256Hex(r.bytes),
        };
      }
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
      if (r.pageCount > maxPages)
        throw new Error(`청구서가 ${maxPages}쪽을 넘습니다(${r.pageCount}쪽). 첨부를 줄여 주세요.`);
      const { dataKey, envelopes } = await encryptBytesForRecipients(
        { tenantId: me.activeTenantId!, generation, recipients: rk.keys },
        [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: r.bytes }],
      );
      return {
        dataKey,
        envelope: envelopes[0]!,
        sizeBytes: r.bytes.length,
        pageCount: r.pageCount,
        pdfSha256: await sha256Hex(r.bytes),
      };
    };
    for (const target of claim.targets) {
      const { dataKey, envelope, sizeBytes, pageCount, pdfSha256 } = await sealOne(target);
      const cipher = envelopeBytes(envelope);
      if (cipher.length > maxBytes)
        throw new Error(
          `청구서 파일이 ${Math.round(maxBytes / 2 ** 20)}MB를 넘습니다. 첨부를 줄이거나 낮은 해상도로 다시 올려 주세요.`,
        );
      const reg = await dispatch(
        claimsApi.endpoints.registerClaimDocuments.initiate(
          {
            id: claim.id,
            body: {
              dataKey,
              expectedVersion: claim.version,
              documents: [
                {
                  targetSeq: target.seq,
                  kind: 'fax_bundle',
                  cipherBytes: cipher.length,
                  sizeBytes,
                  sha256Cipher: await sha256Hex(cipher),
                  pdfSha256,
                  pageCount,
                  commitmentVerified: sensitive.commitmentVerified,
                },
              ],
            },
          },
          { track: false },
        ),
      ).unwrap();
      await dispatch(
        claimsApi.endpoints.uploadFileBytes.initiate({ id: reg.items[0]!.fileId, bytes: cipher }, { track: false }),
      ).unwrap();
      documents.push({ targetSeq: target.seq, pageCount, sizeBytes });
    }
    const ready = await dispatch(
      claimsApi.endpoints.claimDocumentReady.initiate(
        { id: claim.id, body: { expectedVersion: claim.version } },
        { track: false },
      ),
    ).unwrap();
    dispatch(
      claimsApi.util.invalidateTags([
        { type: 'Claim', id: claim.id },
        { type: 'Claim', id: 'LIST' },
      ]),
    );
    const t2 = now();
    return { status: ready.status, documents, timings: { decrypt: t1 - t0, perTarget: t2 - t1, total: t2 - t0 } };
  };
}
