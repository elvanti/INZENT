// 청구 작성 화면. 입력란·필수 표시·서명 자리는 모두 엔진이 만든 렌더 모델을 그대로 그린다.
import { CheckCircle2, ExternalLink, FileText, Paperclip, Trash2, Upload } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { DENTAL_FORMS_FOLDER_URL } from '../../config';
import { bankName } from '../../data/codes';
import { MANDATORY_CONSENTS } from '../../data/consents';
import type { Insurer } from '../../data/insurers';
import type { TemplateEntry } from '../../data/templates';
import { KEYS, SECTIONS } from '../../domain/claim';
import { dentalFormName } from '../../print/ClaimDocument';
import { CustomerPicker } from './CustomerPicker';
import { FieldInput } from './FieldInput';
import { InsurerPicker } from './InsurerPicker';
import { SignaturePad } from './SignaturePad';
import { SubmitPanel, type FaxPort } from './SubmitPanel';
import type { ClaimDraft } from './useClaimDraft';

interface ClaimWizardProps {
  draft: ClaimDraft;
  templates: readonly TemplateEntry[];
  insurers: readonly Insurer[];
  faxPort: FaxPort;
}

function DentalFormsBox({ insurers }: { insurers: readonly Insurer[] }) {
  return (
    <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5 text-xs text-indigo-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-extrabold text-indigo-900">치아보험 — 보험사별 치과치료확인서 양식</span>
        <a
          href={DENTAL_FORMS_FOLDER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white shadow-sm hover:bg-indigo-700"
        >
          <ExternalLink className="h-3 w-3" />
          치과치료확인서 양식 폴더 열기
        </a>
      </div>
      {insurers.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {insurers.map((insurer) => (
            <a
              key={insurer.id}
              href={insurer.dentalFormUrl ?? DENTAL_FORMS_FOLDER_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
            >
              {dentalFormName(insurer)}
              <ExternalLink className="h-2.5 w-2.5" />
            </a>
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-[11px] font-semibold text-rose-600">
          위 &lsquo;청구할 보험사 선택&rsquo;을 눌러 치아보험 청구 대상 보험사를 선택해 주세요.
        </p>
      )}
    </div>
  );
}

function Attachments({ draft }: { draft: ClaimDraft }) {
  const [rejected, setRejected] = useState(0);
  const upload = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length > 0) setRejected(draft.addAttachments(files));
    e.target.value = '';
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
          <Paperclip className="h-4 w-4 text-indigo-600" />
          <span>
            {draft.dental ? '작성된 치과치료확인서 및 영수증' : '첨부 필요서류'} ({draft.attachmentPages}/
            {draft.maxPages}
            장)
          </span>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
          <Upload className="h-3.5 w-3.5" />
          {draft.dental ? '치과치료확인서/서류 첨부' : '영수증/서류 첨부'}
          <input type="file" multiple accept="image/*,.pdf" onChange={upload} className="hidden" />
        </label>
      </div>

      {draft.model.attachments.recommendedDocs.length > 0 && (
        <p className="mt-2 text-[11px] text-slate-500">
          함께 내면 좋은 서류: {draft.model.attachments.recommendedDocs.join(' · ')}
        </p>
      )}
      {rejected > 0 && (
        <p className="mt-2 text-[11px] font-medium text-rose-600">
          최대 {draft.maxPages}장까지 첨부할 수 있어 {rejected}개 파일은 넣지 않았습니다.
        </p>
      )}

      {draft.attachments.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-2">
          {draft.attachments.map((attachment) => (
            <li
              key={attachment.id}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
            >
              <FileText className="h-3.5 w-3.5 text-indigo-500" />
              <span>{attachment.name}</span>
              <button
                type="button"
                aria-label={`${attachment.name} 삭제`}
                onClick={() => draft.removeAttachment(attachment.id)}
                className="ml-1 text-slate-400 hover:text-rose-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-slate-500">
        첨부 파일은 청구서의 서류 목록에 이름만 적힙니다. 파일 자체는 인쇄물·전송에 포함되지 않습니다.
      </p>

      <details className="mt-3 border-t border-slate-100 pt-2.5 text-[11px]">
        <summary className="flex cursor-pointer items-center gap-1.5 text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span>
            개인(신용)정보 수집·이용·조회·제공 필수 동의 {MANDATORY_CONSENTS.length}개 항목이 청구서에 [동의함]으로
            표시됩니다. (눌러서 내용 보기)
          </span>
        </summary>
        <ul className="mt-2 space-y-1.5 pl-5 text-slate-600">
          {MANDATORY_CONSENTS.map((clause) => (
            <li key={clause.id}>
              <strong className="text-slate-800">{clause.title}</strong>
              <div>{clause.summary}</div>
              <div className="text-slate-400">{clause.legalBasis}</div>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

export function ClaimWizard({ draft, templates, insurers, faxPort }: ClaimWizardProps) {
  const account = draft.customer.registeredAccount;

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <CustomerPicker
        customers={draft.customers}
        selected={draft.customer}
        isMinor={draft.insuredIsMinor}
        onSelect={draft.selectCustomer}
        onAdd={draft.addCustomer}
      />

      <InsurerPicker
        insurers={insurers}
        templates={templates}
        activeTemplateId={draft.entry.id}
        selectedIds={draft.insurerIds}
        selected={draft.selectedInsurers}
        dental={draft.dental}
        blocked={draft.blocked}
        onToggle={draft.toggleInsurer}
        onSelectTemplate={draft.selectTemplate}
      />

      {draft.model.sections.map((section) => (
        <section key={section.key} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">{section.label}</h2>
              {section.description && <p className="mt-0.5 text-[11px] text-slate-500">{section.description}</p>}
            </div>
            <span className="shrink-0 text-[11px] font-medium text-slate-400">
              필수 {section.filledRequiredCount}/{section.requiredCount}
            </span>
          </div>

          <div className="space-y-4">
            {section.fields.map((rf) => (
              // 종목·고객이 바뀌면 입력란의 "손댐" 상태도 새로 시작한다.
              <FieldInput
                key={`${draft.entry.id}:${draft.customer.id}:${rf.field.key}`}
                rf={rf}
                onChange={draft.setValue}
              />
            ))}

            {section.key === SECTIONS.reason && draft.dental && <DentalFormsBox insurers={draft.selectedInsurers} />}

            {section.key === SECTIONS.payout && draft.values[KEYS.payoutMethod] === 'registered' && (
              <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-xs text-indigo-950">
                <span className="font-semibold text-indigo-700">선택된 고객 등록계좌:</span>{' '}
                <strong className="ml-1">
                  {bankName(account.bankCode)} {account.accountNumber}
                </strong>{' '}
                (예금주: {account.holderName})
              </div>
            )}
          </div>
        </section>
      ))}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {draft.signatureSlots.map((slot) => {
          const insuredSignature = draft.insuredSignature;
          return (
            <SignaturePad
              key={slot.party.role}
              title={`${slot.party.label} 자필서명`}
              signerName={slot.person.name}
              value={slot.dataUrl}
              onChange={(dataUrl) => draft.sign(slot, dataUrl)}
              copy={
                slot.canCopyInsured && insuredSignature
                  ? { label: '피보험자 서명 붙여넣기', onCopy: () => draft.sign(slot, insuredSignature) }
                  : undefined
              }
              nameInput={
                slot.person.nameEditable
                  ? {
                      value: draft.partyNames[slot.party.role] ?? '',
                      onChange: (name) => draft.setPartyName(slot.party.role, name),
                    }
                  : undefined
              }
            />
          );
        })}
      </section>

      <Attachments draft={draft} />

      {/* 고객이 바뀌면 앞 고객의 발송 내역을 지운다. */}
      <SubmitPanel key={draft.customer.id} draft={draft} port={faxPort} />
    </div>
  );
}
