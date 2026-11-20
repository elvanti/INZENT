// 첨부·서명 PoC. 판정은 모두 packages/shared/src/claim-files 엔진과 템플릿 엔진이 한다.
import {
  CLAIM_ATTACHMENT_KIND_LABELS,
  checkClaimSignatures,
  parseTemplate,
  planClaimAttachmentAdd,
  removeClaimAttachment,
  reorderClaimAttachments,
  resolveParties,
  setClaimAttachmentImageMode,
  summarizeClaimAttachments,
  type ClaimAttachment,
  type ClaimPartyRole,
  type ClaimSignature,
} from '@bozone/shared';
import raw from '../../../../data/claim-templates/non_life/v1.json';
import './base.css';
import './styles.css';

const parsed = parseTemplate(raw);
if (!parsed.ok) throw new Error(parsed.issues.join('\n'));
const template = parsed.template;
const NOW = '2026-11-18T10:00';
const CLAIM = 'C-2026-0042';

let attachments: ClaimAttachment[] = [];
let signatures: ClaimSignature[] = [];
let docVersion = 1;
let seq = 0;
const preview = () => String(docVersion).padStart(64, '0');
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const BUNDLES: Record<string, { name: string; pages: number; kind: ClaimAttachment['kind'] }> = {
  add2: { name: '진단서', pages: 2, kind: 'document' },
  add10: { name: '영수증 묶음', pages: 10, kind: 'document' },
  add30: { name: '진료비 세부내역 PDF', pages: 30, kind: 'document' },
};
const names = new Map<string, string>();

document.getElementById('app')!.innerHTML = `
  <header class="p-header"><div class="p-wrap">
    <h1>첨부·서명</h1>
    <p class="p-warn">가상 청구 ${CLAIM}, 손해보험 템플릿 v${template.version}. 파일은 장수만 흉내 냅니다.</p>
  </div></header>
  <main class="p-wrap p-main cf-grid">
    <section class="p-card"><h2>첨부 (최대 50장)</h2>
      <div class="p-form">
        <button id="add2" class="p-btn sm" type="button">진단서 2장</button>
        <button id="add10" class="p-btn sm" type="button">영수증 10장</button>
        <button id="add30" class="p-btn sm" type="button">PDF 30장</button>
      </div>
      <div id="attSummary" class="p-result"></div>
      <div id="attMsg" class="cf-msg"></div>
      <ol id="attList" class="cf-list"></ol>
    </section>
    <section class="p-card"><h2>서명</h2>
      <div class="p-form">
        <label><input id="minor" type="checkbox" /> 피보험자 미성년</label>
        <select id="guardian"><option value="joint">공동 친권</option><option value="single_father">단독(아버지)</option><option value="single_mother">단독(어머니)</option></select>
      </div>
      <div class="p-form">
        <label><input id="sameContractor" type="checkbox" checked /> 계약자 = 피보험자</label>
        <label><input id="sameBeneficiary" type="checkbox" checked /> 수익자 = 피보험자</label>
      </div>
      <div id="signers" class="cf-signers"></div>
      <button id="editDoc" class="p-btn sm" type="button">청구 내용 수정(문서 바뀜)</button>
      <div id="sigResult" class="p-result"></div>
    </section>
  </main>`;

function renderAttachments(msg = '') {
  const s = summarizeClaimAttachments(attachments, template.attachments.maxPages);
  $('attSummary').textContent = `합계 ${s.totalPages} / ${s.limit}장 · 남은 ${s.remaining}장`;
  $('attMsg').textContent = msg;
  $('attList').innerHTML = s.items
    .map(
      (a) => `<li data-id="${a.id}"><span class="cf-order">${a.pageOrder}</span>
      <span class="cf-name">${names.get(a.id)} · ${a.pageCount}장 · ${CLAIM_ATTACHMENT_KIND_LABELS[a.kind]} · ${a.imageMode === 'scan' ? '스캔' : '원본'}</span>
      <span class="cf-actions"><button class="p-btn sm cf-first" type="button">맨 앞으로</button>
      <button class="p-btn sm cf-mode" type="button">원본/스캔</button>
      <button class="p-btn sm cf-del" type="button">삭제</button></span></li>`,
    )
    .join('');
}

function context() {
  const g = $<HTMLSelectElement>('guardian').value;
  const values =
    g === 'joint'
      ? { guardian_mode: 'joint' }
      : { guardian_mode: 'single', guardian_single_relation: g.replace('single_', '') };
  return { values, context: { insured_is_minor: $<HTMLInputElement>('minor').checked } };
}

function renderSignatures() {
  const { values, context: ctx } = context();
  const parties = resolveParties(template, values, ctx);
  const sameAs: Partial<Record<ClaimPartyRole, ClaimPartyRole>> = {};
  if ($<HTMLInputElement>('sameContractor').checked) sameAs.contractor = 'insured';
  if ($<HTMLInputElement>('sameBeneficiary').checked) sameAs.beneficiary = 'insured';
  $('signers').innerHTML = parties
    .filter((p) => p.signature && p.required && !sameAs[p.role])
    .map((p) => {
      const done = signatures.some((s) => s.partyRole === p.role);
      return `<button class="p-btn sm cf-sign" data-role="${p.role}" type="button">${p.label} ${done ? '다시 서명' : '서명'}</button>`;
    })
    .join('');
  const r = checkClaimSignatures({ claimId: CLAIM, parties, signatures, currentPreviewSha256: preview(), sameAs });
  const label = (role: string) => parties.find((p) => p.role === role)?.label ?? role;
  $('sigResult').innerHTML = r.ready
    ? '<span class="p-badge ok">서명 완료</span> 보낼 수 있습니다.'
    : `<span class="p-badge bad">미완료</span> ${[
        r.missing.length ? `서명 필요: ${r.missing.map(label).join(', ')}` : '',
        r.stale.length ? `문서가 바뀌어 다시 서명: ${r.stale.map(label).join(', ')}` : '',
        ...r.issues.filter((i) => i.code !== 'unexpected_role').map((i) => i.message),
      ]
        .filter(Boolean)
        .join(' · ')}`;
}

document.addEventListener('click', (e) => {
  const el = e.target as HTMLElement;
  const li = el.closest<HTMLElement>('#attList li');
  if (BUNDLES[el.id]) {
    const b = BUNDLES[el.id]!;
    seq += 1;
    const id = `att${seq}`;
    const r = planClaimAttachmentAdd(
      attachments,
      [{ fileId: `file${seq}`, kind: b.kind, imageMode: 'original', pageCount: b.pages, uploadedBy: 'planner' }],
      { claimId: CLAIM, now: NOW, ids: [id], maxPages: template.attachments.maxPages },
    );
    if (!r.ok) {
      renderAttachments(
        r.reason === 'over_limit' ? `한도를 넘어 붙이지 않았습니다. ${r.fits}장까지 더 붙일 수 있습니다.` : r.reason,
      );
      return;
    }
    names.set(id, b.name);
    attachments = [...attachments, ...r.added];
    renderAttachments();
  } else if (li) {
    const id = li.dataset.id!;
    const r = el.classList.contains('cf-del')
      ? removeClaimAttachment(attachments, id, NOW)
      : el.classList.contains('cf-mode')
        ? setClaimAttachmentImageMode(
            attachments,
            id,
            attachments.find((a) => a.id === id)!.imageMode === 'scan' ? 'original' : 'scan',
          )
        : el.classList.contains('cf-first')
          ? reorderClaimAttachments(attachments, [
              id,
              ...summarizeClaimAttachments(attachments)
                .items.map((a) => a.id)
                .filter((x) => x !== id),
            ])
          : null;
    if (r?.ok) attachments = r.rows;
    renderAttachments(r && !r.ok ? r.reason : '');
  } else if (el.classList.contains('cf-sign')) {
    const role = el.dataset.role as ClaimPartyRole;
    seq += 1;
    signatures = [
      ...signatures.filter((s) => s.partyRole !== role),
      {
        id: `sig${seq}`,
        claimId: CLAIM,
        partyRole: role,
        signerName: role === 'insured' ? '김하늘' : role === 'guardian_father' ? '김민준' : '이서연',
        method: 'in_person',
        signatureRequestId: null,
        imageFileId: `img${seq}`,
        previewSha256: preview(),
        commitmentSha256: null,
        consentDocumentIds: [],
        ip: null,
        userAgent: null,
        signedAt: NOW,
        createdAt: NOW,
      },
    ];
    renderSignatures();
  } else if (el.id === 'editDoc') {
    docVersion += 1;
    renderSignatures();
  }
});
for (const id of ['minor', 'guardian', 'sameContractor', 'sameBeneficiary'])
  $(id).addEventListener('change', renderSignatures);

renderAttachments();
renderSignatures();
