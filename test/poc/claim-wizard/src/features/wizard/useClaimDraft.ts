// 작성 중인 청구 한 건의 상태. 화면은 여기서 계산한 결과(렌더 모델, 서명 자리, 빠진 것 목록)만 그린다.
import { buildRenderModel, type PartyRequirement, type PartyRole } from '@bozone/shared';
import { useMemo, useState } from 'react';
import { DENTAL_FORMS_FOLDER_URL } from '../../config';
import { bankName, CODE_OPTIONS } from '../../data/codes';
import { DEFAULT_CUSTOMER, SAMPLE_CUSTOMERS, type SavedCustomer } from '../../data/customers';
import type { Insurer } from '../../data/insurers';
import { DEFAULT_TEMPLATE, type TemplateEntry } from '../../data/templates';
import {
  defaultValues,
  ineligibility,
  isDentalClaim,
  KEYS,
  linesInUse,
  type FormValues,
  type Ineligibility,
} from '../../domain/claim';
import {
  resolvePerson,
  signerKey,
  validSignature,
  type PartyNames,
  type PartyPerson,
  type Signatures,
} from '../../domain/parties';
import { localDateString } from '../../lib/date';
import { isMinorOn } from '../../lib/rrn';
import type { ClaimDocumentProps } from '../../print/ClaimDocument';

export interface Attachment {
  id: string;
  name: string;
  category: string;
  pages: number;
  sizeKb: number;
}

export interface SignatureSlot {
  party: PartyRequirement;
  person: PartyPerson;
  /** 지금 이 사람의 서명(다른 사람이 한 서명이 남아 있으면 null) */
  dataUrl: string | null;
  /** 피보험자와 같은 사람이라 피보험자 서명을 그대로 써도 되는 자리 */
  canCopyInsured: boolean;
}

export function useClaimDraft(templates: TemplateEntry[], insurers: Insurer[]) {
  const [today] = useState(() => localDateString(new Date()));
  const [customers, setCustomers] = useState<SavedCustomer[]>(SAMPLE_CUSTOMERS);
  const [customerId, setCustomerId] = useState(DEFAULT_CUSTOMER.id);
  const [templateId, setTemplateId] = useState(DEFAULT_TEMPLATE.id);
  /** 템플릿별로 사용자가 고친 값. 종목을 바꿔도 다른 종목의 값이 섞이지 않는다. */
  const [edits, setEdits] = useState<Record<string, FormValues>>({});
  const [insurerIds, setInsurerIds] = useState<string[]>(DEFAULT_CUSTOMER.preferredInsurerIds);
  const [signatures, setSignatures] = useState<Signatures>({});
  const [partyNames, setPartyNames] = useState<PartyNames>({});
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  const customer = customers.find((c) => c.id === customerId) ?? DEFAULT_CUSTOMER;
  const entry = templates.find((e) => e.id === templateId) ?? templates[0] ?? DEFAULT_TEMPLATE;
  const { template } = entry;

  const values = useMemo<FormValues>(
    () => ({ ...defaultValues(template, customer, today), ...edits[entry.id] }),
    [template, customer, today, edits, entry.id],
  );
  const insuredIsMinor = useMemo(() => isMinorOn(customer.rrn, new Date()), [customer.rrn]);
  const model = useMemo(
    () =>
      buildRenderModel(template, values, { context: { insured_is_minor: insuredIsMinor }, codeOptions: CODE_OPTIONS }),
    [template, values, insuredIsMinor],
  );
  /** 지금 작성 중이 아닌 템플릿도 같은 고객·입력값 기준으로 미리 볼 수 있게 한다(편집기용). */
  const previewModel = (other: TemplateEntry) =>
    buildRenderModel(
      other.template,
      { ...defaultValues(other.template, customer, today), ...edits[other.id] },
      { context: { insured_is_minor: insuredIsMinor }, codeOptions: CODE_OPTIONS },
    );

  const dental = isDentalClaim(template, values);
  const knownLines = useMemo(() => linesInUse(insurers), [insurers]);
  const blocked = (insurer: Insurer): Ineligibility | null => ineligibility(insurer, template.line, dental, knownLines);
  const selectedInsurers = insurers.filter((i) => insurerIds.includes(i.id) && !blocked(i));

  const signatureSlots: SignatureSlot[] = model.signatureParties.map((party) => {
    const person = resolvePerson(party.role, customer, values, partyNames);
    return {
      party,
      person,
      dataUrl: person.name ? validSignature(signatures, party.role, signerKey(customer.id, person)) : null,
      canCopyInsured: party.role !== 'insured' && person.isInsured && party.same_as.includes('insured'),
    };
  });
  const insuredSignature = signatureSlots.find((s) => s.party.role === 'insured')?.dataUrl ?? null;

  const { maxPages } = model.attachments;
  const attachmentPages = attachments.reduce((sum, a) => sum + a.pages, 0);

  /** 발송·인쇄 전에 채워야 할 것. 비어 있으면 준비 완료. */
  const missing: string[] = [];
  if (selectedInsurers.length === 0) {
    missing.push(
      dental ? '치아보험 청구가 가능한 보험사를 1곳 이상 선택해 주세요.' : '청구할 보험사를 1곳 이상 선택해 주세요.',
    );
  }
  const [firstIssue] = model.issues;
  if (firstIssue) missing.push(firstIssue.message);
  for (const slot of signatureSlots) {
    if (!slot.person.name) missing.push(`${slot.party.label} 성명을 입력해 주세요.`);
    else if (!slot.dataUrl) missing.push(`${slot.party.label} 자필서명을 입력해 주세요.`);
  }

  const selectCustomer = (next: SavedCustomer) => {
    setCustomerId(next.id);
    if (next.preferredInsurerIds.length > 0) setInsurerIds(next.preferredInsurerIds);
    // 앞 고객의 서명·서류·예금주가 다음 고객 청구서에 남지 않게 비운다.
    setSignatures({});
    setPartyNames({});
    setAttachments([]);
    setEdits((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([id, v]) => [
          id,
          Object.fromEntries(Object.entries(v).filter(([k]) => k !== KEYS.payoutHolder)),
        ]),
      ),
    );
  };

  const addCustomer = (created: SavedCustomer) => {
    setCustomers((prev) => [created, ...prev]);
    selectCustomer(created);
  };

  const setValue = (key: string, value: unknown) => {
    setEdits((prev) => ({ ...prev, [entry.id]: { ...prev[entry.id], [key]: value } }));
  };

  const toggleInsurer = (insurer: Insurer) => {
    if (blocked(insurer)) return;
    setInsurerIds((prev) =>
      prev.includes(insurer.id) ? prev.filter((id) => id !== insurer.id) : [...prev, insurer.id],
    );
  };

  const sign = (slot: SignatureSlot, dataUrl: string | null) => {
    setSignatures((prev) => {
      const next = { ...prev };
      if (dataUrl) next[slot.party.role] = { dataUrl, signerKey: signerKey(customer.id, slot.person) };
      else delete next[slot.party.role];
      return next;
    });
  };

  const setPartyName = (role: PartyRole, name: string) => setPartyNames((prev) => ({ ...prev, [role]: name }));

  /** 템플릿의 최대 장수를 넘는 파일은 받지 않는다. 받지 못한 파일 수를 돌려준다. */
  const addAttachments = (files: readonly File[]): number => {
    const room = Math.max(0, maxPages - attachmentPages);
    const accepted = files.slice(0, room);
    const stamp = Date.now();
    setAttachments((prev) => [
      ...prev,
      ...accepted.map((f, index) => ({
        id: `att_${stamp}_${index}`,
        name: f.name,
        category: dental ? '치과치료확인서 / 구비서류' : '청구 구비서류',
        pages: 1,
        sizeKb: Math.max(1, Math.round(f.size / 1024)),
      })),
    ]);
    return files.length - accepted.length;
  };

  const removeAttachment = (id: string) => setAttachments((prev) => prev.filter((a) => a.id !== id));

  /** 인쇄·저장할 문서 내용. 보험사 목록만 바꿔 한 곳용/전체용을 만든다. */
  const documentProps = (forInsurers: readonly Insurer[]): ClaimDocumentProps => {
    const account = customer.registeredAccount;
    return {
      insurers: forInsurers,
      model,
      parties: model.parties
        .filter((p) => p.required)
        .map((party) => {
          const person = resolvePerson(party.role, customer, values, partyNames);
          const slot = signatureSlots.find((s) => s.party.role === party.role);
          return {
            role: party.role,
            label: party.label,
            name: person.name,
            rrn: person.rrn,
            phone: person.phone,
            signature: party.signature,
            signatureDataUrl: slot?.dataUrl ?? null,
          };
        }),
      registeredAccount:
        model.values[KEYS.payoutMethod] === 'registered'
          ? {
              bankName: bankName(account.bankCode),
              accountNumber: account.accountNumber,
              holderName: account.holderName,
            }
          : null,
      attachments,
      claimDate: today,
      dental,
      dentalFormsFolderUrl: DENTAL_FORMS_FOLDER_URL,
    };
  };

  return {
    today,
    customers,
    customer,
    insuredIsMinor,
    entry,
    template,
    values,
    model,
    previewModel,
    dental,
    blocked,
    insurerIds,
    selectedInsurers,
    signatureSlots,
    partyNames,
    insuredSignature,
    attachments,
    attachmentPages,
    maxPages,
    missing,
    ready: missing.length === 0,
    selectCustomer,
    addCustomer,
    selectTemplate: setTemplateId,
    setValue,
    toggleInsurer,
    sign,
    setPartyName,
    addAttachments,
    removeAttachment,
    documentProps,
  };
}

export type ClaimDraft = ReturnType<typeof useClaimDraft>;
