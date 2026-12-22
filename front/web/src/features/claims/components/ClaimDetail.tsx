import { isOpenLink, useLinkExpiry } from '../../../platform/useLinkExpiry';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_ACCIDENT_TYPE_LABELS,
  CLAIM_LINE_LABELS,
  inPersonSignPreview,
  rowsText,
  CLAIM_STATUS_LABELS,
  CLAIM_TARGET_STATUS_LABELS,
  SIGNING_LINK_STATUS_LABELS,
  type ClaimTargetStatus,
  type SigningLinkStatus,
} from '@inzent/shared';
import {
  Badge,
  Button,
  Checkbox,
  ChevronLeftIcon,
  Dialog,
  DotIcon,
  Notice,
  PageHeader,
  Panel,
  PencilIcon,
  Select,
  TextField,
  useToast,
} from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { PARTY_ROLE_LABELS, SignaturePad } from '../../sign';
import { useAppDispatch } from '../../../state/store';
import {
  useDeleteClaimMutation,
  useGetClaimQuery,
  useIssueSigningLinkMutation,
  useListClaimPartiesQuery,
  useListAttachmentsQuery,
  useListInsurersQuery,
  useListSignaturesQuery,
  useListSigningLinksQuery,
  useRecipientKeysQuery,
  useRemoveAttachmentMutation,
  useReorderAttachmentsMutation,
  useRevokeSigningLinkMutation,
  useSetClaimTargetsMutation,
  useTransitionClaimMutation,
} from '../api';
import { saveInPersonSignature, uploadAttachment } from '../flows';
import { ATTACHMENT_KIND_LABELS, ATTACHMENT_MAX_PAGES } from '../model/attachments';
import { errorOf } from '../../../platform/api/errors';
import { STATUS_TONE } from '../model/statusTone';
import { ClaimSteps } from './ClaimSteps';
import { generatedApi } from '../../../platform/api/generated';
import { claimSignaturePlan } from '../model/signatures';
import { pinnedTemplate } from '../model/templates';
import type { AttachmentKind, ClaimDetail } from '../model/types';
import { ClaimPdfPanel } from '../pdf/ClaimPdfPanel';
import { PartiesPanel } from './PartiesPanel';
import { NotesPanel } from './NotesPanel';
import { SigningLinkShare } from './SigningLinkShare';

const EDITABLE = ['draft'];
const LINKABLE = ['draft', 'awaiting_signature'];
// 전이 표(0007 claim_status_transition): 취소는 작성 중·비대면 대기·서명 완료에서만(전송 중 취소는 전송 화면 몫)
const CANCELABLE = ['draft', 'awaiting_signature', 'signed'];
// 전이 표: 서명 대기·서명 완료 → 작성 중(서명 무효·열린 링크 회수)
const REVERTIBLE = ['awaiting_signature', 'signed'];

export function ClaimDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const toast = useToast();
  const claim = useGetClaimQuery({ id });
  const [transition] = useTransitionClaimMutation();
  const [remove] = useDeleteClaimMutation();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDraft, setConfirmDraft] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const template = useMemo(
    () => (claim.currentData ? pinnedTemplate(claim.currentData)?.template : undefined),
    [claim.currentData],
  );
  const parties = useListClaimPartiesQuery({ id }, { skip: !claim.currentData });
  const hasSigner = template?.parties.some((p) => p.signature) ?? false;
  const fields = useMemo(() => new Map((template?.fields ?? []).map((f) => [f.key, f])), [template]);

  if (!claim.currentData && !claim.isError) return <p role="status">불러오는 중…</p>;
  // 다시 받기만 실패했으면(이전 데이터가 남아 있으면) 화면을 지우지 않는다
  if (claim.isError && !claim.currentData)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(claim.error).message}
      </Notice>
    );
  const c = claim.currentData!;
  const partyList = parties.isError ? undefined : parties.currentData;
  const plan = template && partyList ? claimSignaturePlan(template, c.values, c.accidentType, partyList) : undefined;
  // 서명 칸이 조건부(예: 친권자)뿐이라 이 청구에 필요한 서명이 없으면 서명 없는 양식처럼 문서 생성으로 간다
  const needsSignature = hasSigner && !(plan && !plan.conflict && plan.roles.length === 0);
  const canUntact = !!plan && !plan.conflict && plan.roles.length === 1 && plan.roles[0] === 'insured';
  const advance = async () => {
    setBusy(true);
    try {
      await transition({ id: c.id, body: { to: 'signed', version: c.version } }).unwrap();
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setBusy(false);
    }
  };
  // 서명 대기·서명 완료 청구를 고치려면 작성 중으로 되돌린다(서명 무효·열린 링크 회수는 DB가 한다). 대상·당사자·내용 수정은 작성 중에서만 된다
  const backToDraft = async () => {
    setBusy(true);
    try {
      await transition({ id: c.id, body: { to: 'draft', version: c.version } }).unwrap();
      toast.show({ tone: 'success', title: '작성 중으로 되돌렸습니다. 받은 서명은 다시 받아야 합니다.' });
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setBusy(false);
      setConfirmDraft(false);
    }
  };
  const cancel = async () => {
    setBusy(true);
    try {
      await transition({ id: c.id, body: { to: 'canceled', version: c.version } }).unwrap();
      toast.show({ tone: 'success', title: '청구를 취소했습니다.' });
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setBusy(false);
      setConfirmCancel(false);
    }
  };
  const del = async () => {
    setBusy(true);
    try {
      await remove({ id: c.id }).unwrap();
      toast.show({ tone: 'success', title: '청구를 삭제했습니다.' });
      navigate('/claims', { replace: true });
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };
  // 선택형은 선택지 이름으로(코드값을 그대로 보이지 않는다, 2026-11-26 사용자 지시: 요약은 모두 한글)
  const valueText = (key: string, v: unknown) => {
    const label = (x: unknown) => fields.get(key)?.options?.find((o) => o.value === x)?.label ?? String(x);
    const f = fields.get(key);
    if (f?.type === 'rows') return rowsText(f, v);
    return Array.isArray(v) ? v.map(label).join(', ') : typeof v === 'boolean' ? (v ? '예' : '아니오') : label(v);
  };

  return (
    <>
      <Link to="/claims" className={page.backLink}>
        <ChevronLeftIcon aria-hidden="true" />
        청구 목록
      </Link>
      <PageHeader
        title={`청구 ${c.claimNo}번 · ${c.insuredName}`}
        actions={
          <Badge size="md" tone={STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral'} icon={<DotIcon />}>
            {CLAIM_STATUS_LABELS[c.status]}
          </Badge>
        }
      />
      <ClaimSteps status={c.status} />
      <div className={page.stack}>
        {c.insuredCustomerId ? <RrnNotice customerId={c.insuredCustomerId} /> : null}
        <Panel aria-label="청구 정보">
          <dl className={page.dl}>
            {(
              [
                ['보험 종류', CLAIM_LINE_LABELS[c.line]],
                ['서명 방식', !needsSignature ? '서명 불필요' : c.signMode === 'untact' ? '비대면' : '대면'],
                ['사고 유형', c.accidentType ? CLAIM_ACCIDENT_TYPE_LABELS[c.accidentType] : null],
                ['사고일', c.accidentDate],
                // 템플릿에서 빠진 항목(예: 지운 청구 범위)은 영문 키로 보이지 않게 숨긴다
                ...Object.entries(c.values).flatMap(([k, v]) => {
                  const f = fields.get(k);
                  return f ? [[f.label, valueText(k, v)] as const] : [];
                }),
              ] as [string, string | null][]
            ).map(([k, v], i) => (
              // 고정 행과 템플릿 필드가 같은 이름(사고일 등)일 수 있어 위치를 섞어 키를 만든다
              <div key={`${i}:${k}`}>
                <dt>{k}</dt>
                <dd>{v ?? '—'}</dd>
              </div>
            ))}
          </dl>
          {EDITABLE.includes(c.status) ? (
            <Button variant="secondary" icon={<PencilIcon />} onClick={() => navigate(`/claims/${c.id}/edit`)}>
              내용 수정
            </Button>
          ) : null}
          {REVERTIBLE.includes(c.status) ? (
            <Button variant="secondary" onClick={() => setConfirmDraft(true)}>
              작성 중으로 되돌리기
            </Button>
          ) : null}
        </Panel>
        <PartiesPanel key={`parties-${c.id}`} claimId={c.id} claimStatus={c.status} />
        <TargetsPanel claim={c} />
        <AttachmentsPanel claim={c} />
        {c.templateReviewRequired ? (
          <Notice tone="warning">재청구 양식이 변경됐습니다. 내용 수정에서 항목을 확인하고 저장해 주세요.</Notice>
        ) : !template ? (
          <Notice tone="danger">청구에 저장된 양식을 읽을 수 없습니다.</Notice>
        ) : (
          <>
            {!needsSignature && LINKABLE.includes(c.status) ? (
              <Panel title="문서 생성">
                <Notice tone="info">이 청구서 양식에는 고객이 서명할 칸이 없어 서명 링크가 필요 없습니다.</Notice>
                {!c.targets.length ? <Notice tone="warning">청구할 보험사를 먼저 골라 주세요.</Notice> : null}
                <Button disabled={!c.targets.length} loading={busy} onClick={() => void advance()}>
                  문서 생성 단계로
                </Button>
              </Panel>
            ) : null}
            {hasSigner && plan?.conflict ? (
              <Notice tone="warning">
                청구 내용과 청구 당사자의 동일인 지정이 다릅니다. 수익자 관계를 확인해 주세요.
              </Notice>
            ) : null}
            {needsSignature ? (
              <SignaturesPanel
                key={c.id}
                claim={c}
                roles={plan && !plan.conflict ? plan.roles : []}
                parties={partyList?.items ?? []}
              />
            ) : null}
            <ClaimPdfPanel claim={c} />
            {needsSignature && c.signMode === 'untact' && LINKABLE.includes(c.status) ? (
              <SigningLinksPanel key={'links-' + c.id} claim={c} canUntact={canUntact} checked={!!plan} />
            ) : null}
          </>
        )}
        <NotesPanel key={c.id} claim={c} />
        {CANCELABLE.includes(c.status) ? (
          <Button variant="danger" onClick={() => setConfirmCancel(true)}>
            청구 취소
          </Button>
        ) : null}
        {c.status !== 'sending' ? (
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            청구 삭제
          </Button>
        ) : null}
      </div>
      <Dialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title="청구를 삭제할까요?"
        description="목록과 상세에서 사라지며 화면에서 되돌릴 수 없습니다. 보낸 서명 링크는 취소됩니다. 기록은 보관 기간 동안 서버에 남습니다."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
              닫기
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void del()}>
              삭제
            </Button>
          </>
        }
      />
      <Dialog
        open={confirmDraft}
        onOpenChange={setConfirmDraft}
        title="작성 중으로 되돌릴까요?"
        description="받은 서명은 무효가 되고 보낸 서명 링크는 취소됩니다. 보험사·청구 당사자·내용을 고친 뒤 서명을 다시 받아 주세요."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDraft(false)}>
              닫기
            </Button>
            <Button loading={busy} onClick={() => void backToDraft()}>
              작성 중으로 되돌리기
            </Button>
          </>
        }
      />
      <Dialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="청구를 취소할까요?"
        description="취소한 청구는 다시 보낼 수 없습니다(재청구로 새로 작성)."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
              닫기
            </Button>
            <Button variant="danger" loading={busy} onClick={() => void cancel()}>
              청구 취소
            </Button>
          </>
        }
      />
    </>
  );
}

/** 피보험자 고객의 주민번호 13자리가 없으면 안내(보험사 원본 청구서에 필요, 2026-11-28). claims 는 customers 를 import 하지 않아 생성 훅을 쓴다 */
function RrnNotice({ customerId }: { customerId: string }) {
  const customer = generatedApi.useGetCustomerQuery({ id: customerId });
  if (!customer.data || customer.data.rrnStored) return null;
  return (
    <Notice tone="warning">
      피보험자 {customer.data.name}의 주민번호 13자리가 저장돼 있지 않습니다. 보험사 원본 청구서에는 뒷자리까지 전부
      필요합니다. <Link to={`/customers/${customerId}`}>고객 정보에서 입력</Link>
    </Notice>
  );
}

/** 청구 대상 보험사(최대 3곳). DB가 작성 중에서만 바꾸게 한다(서명 대기·완료는 작성 중으로 되돌린 뒤) */
function TargetsPanel({ claim }: { claim: ClaimDetail }) {
  const [setTargets] = useSetClaimTargetsMutation();
  const editable = claim.status === 'draft';
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<number[]>(claim.targets.map((t) => t.insurerId));
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const insurers = useListInsurersQuery({ line: claim.line }, { skip: !editing });
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await setTargets({ id: claim.id, body: { targets: picked.map((insurerId) => ({ insurerId })) } }).unwrap();
      setEditing(false);
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel title="청구할 보험사">
      {editing ? (
        <>
          <p className={page.muted}>최대 3곳까지 고를 수 있습니다.</p>
          {editing && !insurers.data && !insurers.isError ? <p role="status">불러오는 중…</p> : null}
          {insurers.data?.items.map((i) => (
            <Checkbox
              key={i.id}
              label={i.name}
              help={i.faxAvailable ? undefined : '접수 팩스 미확인'}
              checked={picked.includes(i.id)}
              disabled={!picked.includes(i.id) && picked.length >= 3}
              onCheckedChange={(on) => setPicked((p) => (on ? [...p, i.id] : p.filter((x) => x !== i.id)))}
            />
          ))}
          {insurers.data?.items.length === 0 ? <Notice>이 보험 종류에 등록된 보험사가 없습니다.</Notice> : null}
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setEditing(false)}>
              취소
            </Button>
            <Button loading={busy} disabled={picked.length === 0} onClick={() => void save()}>
              저장
            </Button>
          </div>
        </>
      ) : claim.targets.length === 0 ? (
        <Notice tone="warning">아직 보험사를 고르지 않았습니다.</Notice>
      ) : (
        <ul className={page.list}>
          {claim.targets.map((t) => (
            <li key={t.seq} className={page.spread}>
              <span>{t.insurerName ?? t.insurerId}</span>
              <Badge>{CLAIM_TARGET_STATUS_LABELS[t.status as ClaimTargetStatus] ?? t.status}</Badge>
            </li>
          ))}
        </ul>
      )}
      {editable && !editing ? (
        <Button
          variant="secondary"
          onClick={() => (setPicked(claim.targets.map((t) => t.insurerId)), setEditing(true))}
        >
          보험사 고르기
        </Button>
      ) : REVERTIBLE.includes(claim.status) ? (
        <p className={page.muted}>보험사를 바꾸려면 위의 ‘작성 중으로 되돌리기’를 먼저 눌러 주세요.</p>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}

/** 비대면 서명 링크(TASK-075): 발급하면 설계사가 카카오톡·문자(설계사 기기의 앱)로 고객에게 보낸다. 서버 문자 발송은 N35 결정 대기 */
function SigningLinksPanel({
  claim,
  canUntact,
  checked,
}: {
  claim: ClaimDetail;
  canUntact: boolean;
  checked: boolean;
}) {
  const links = useListSigningLinksQuery({ id: claim.id });
  // 고객 서명은 담당 설계사 기기 키로 암호화해 제출된다 → 키가 없으면 고객이 마지막 단계에서 막힌다(2026-11-28 브라우저 재현)
  const keys = useRecipientKeysQuery({ ownerUserId: claim.ownerUserId });
  const noKeys = keys.data !== undefined && keys.data.keys.length === 0;
  const [issueLink] = useIssueSigningLinkMutation();
  const [revokeLink] = useRevokeSigningLinkMutation();
  // 문자 받는 번호: 피보험 고객 휴대폰(등록 고객일 때만)
  const phone = generatedApi.useGetCustomerQuery(
    { id: claim.insuredCustomerId ?? '' },
    { skip: !claim.insuredCustomerId },
  ).currentData?.phone;
  const [issued, setIssued] = useState<{ requestId: string; link: string } | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const items = useLinkExpiry(links.currentData?.items);
  const open = items.find(isOpenLink);
  const issue = async () => {
    setBusy(true);
    setError(null);
    try {
      // 응답의 링크(토큰)는 로컬 상태로만 들고, RTK mutation 캐시 항목은 곧바로 지운다.
      const p = issueLink({ id: claim.id, body: { roles: ['insured'] } });
      try {
        setIssued(await p.unwrap());
      } finally {
        p.reset();
      }
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (id: string) => {
    try {
      await revokeLink({ id }).unwrap();
      setIssued(null);
    } catch (e) {
      setError(operationError(e));
    }
  };
  return (
    <Panel title="비대면 서명 링크">
      <p className={page.muted}>
        고객은 링크를 열고 생년월일로 본인 확인 후 서명합니다. 링크는 72시간 동안 유효하고 한 번만 제출할 수 있습니다.
      </p>
      {canUntact && issued && issued.requestId === open?.id ? (
        <>
          <Notice tone="success">
            링크를 만들었습니다. 이 화면을 벗어나면 다시 볼 수 없으니 지금 고객에게 전달해 주세요.
          </Notice>
          <SigningLinkShare link={issued.link} phone={phone} />
        </>
      ) : null}
      {items.length ? (
        <ul className={page.list} aria-label="발급한 링크">
          {items.map((l) => (
            <li key={l.id} className={page.spread}>
              <span className={page.muted}>
                {SIGNING_LINK_STATUS_LABELS[l.status as SigningLinkStatus] ?? l.status} ·{' '}
                {new Date(l.expiresAt).toLocaleString('ko-KR')}까지 · 확인 {l.attempts}/{l.maxAttempts}
              </span>
              {isOpenLink(l) ? (
                <Button variant="ghost" onClick={() => void revoke(l.id)}>
                  회수
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {!claim.insuredCustomerId ? (
        <Notice tone="warning">
          피보험자가 등록 고객과 연결되지 않아 링크를 만들 수 없습니다(고객은 생년월일로 본인 확인을 합니다). 내용
          수정에서 피보험자를 등록 고객 중에서 골라 주세요.
        </Notice>
      ) : noKeys ? (
        <Notice tone="warning">
          담당 설계사의 기기 암호 키가 없어 고객이 서명을 제출할 수 없습니다. 2단계 인증과 이 기기 등록을 마친 뒤 링크를
          만들어 주세요. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : !checked ? null : !canUntact ? (
        <Notice tone="warning">
          피보험자 외에 서명이 필요한 당사자가 있습니다. 같은 사람은 청구 당사자에서 동일로 지정하고, 다른 사람은 내용
          수정에서 대면 서명을 선택해 각자 서명해 주세요.
        </Notice>
      ) : !open ? (
        <Button loading={busy} onClick={() => void issue()}>
          서명 링크 만들기
        </Button>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}

/** 서명 목록(대면·비대면) + 대면 서명 받기(작성 중, 대면 방식) + 서명 완료 표시 */
function SignaturesPanel({
  claim,
  roles,
  parties,
}: {
  claim: ClaimDetail;
  roles: string[];
  parties: { role: string; name: string | null }[];
}) {
  const dispatch = useAppDispatch();
  const [transition] = useTransitionClaimMutation();
  const sigs = useListSignaturesQuery({ id: claim.id });
  const valid = (sigs.currentData?.items ?? []).filter((s) => !s.invalidatedAt && s.method === claim.signMode);
  const canSign =
    roles.length > 0 &&
    !!sigs.currentData &&
    !sigs.isError &&
    claim.signMode === 'in_person' &&
    claim.status === 'draft';
  const availableRoles = roles.filter((r) => !valid.some((s) => s.partyRole === r));
  const [role, setRole] = useState('insured');
  const effectiveRole = availableRoles.includes(role) ? role : (availableRoles[0] ?? '');
  const defaultName =
    parties.find((p) => p.role === effectiveRole)?.name ?? (effectiveRole === 'insured' ? claim.insuredName : '');
  const [nameEdit, setNameEdit] = useState<string | null>(null);
  const name = nameEdit ?? defaultName;
  const [png, setPng] = useState<Uint8Array | null>(null);
  const [padKey, setPadKey] = useState(0);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (effectiveRole !== role) {
      setRole(effectiveRole);
      setNameEdit(null);
      setPng(null);
    }
  }, [effectiveRole, role]);
  const preview = inPersonSignPreview({
    claimNo: claim.claimNo,
    insuredName: claim.insuredName,
    insurerNames: [...claim.targets].sort((a, b) => a.seq - b.seq).map((t) => t.insurerName ?? String(t.insurerId)),
  });
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  if (!canSign && valid.length === 0) return null;
  return (
    <Panel title="서명">
      {valid.length ? (
        <ul className={page.list} aria-label="받은 서명">
          {valid.map((s) => (
            <li key={s.id} className={page.spread}>
              <span>
                {PARTY_ROLE_LABELS[s.partyRole] ?? s.partyRole} · {s.signerName}
              </span>
              <Badge tone="success">{s.method === 'untact' ? '비대면' : '대면'}</Badge>
            </li>
          ))}
        </ul>
      ) : null}
      {canSign ? (
        <>
          {availableRoles.length ? (
            <>
              <Select
                label="서명하는 사람"
                options={availableRoles.map((value) => ({ value, label: PARTY_ROLE_LABELS[value] ?? value }))}
                value={effectiveRole}
                onValueChange={(r) => {
                  setPng(null);
                  setNameEdit(null);
                  setRole(r);
                }}
              />
              <TextField
                label="서명자 이름"
                required
                maxLength={50}
                value={name}
                onChange={(e) => {
                  setNameEdit(e.target.value);
                }}
              />
              <SignaturePad
                key={effectiveRole + padKey}
                label={PARTY_ROLE_LABELS[effectiveRole] ?? effectiveRole}
                onChange={setPng}
              />
              <Button
                loading={busy}
                disabled={!png || !name.trim() || !effectiveRole}
                onClick={() =>
                  void run(async () => {
                    await dispatch(saveInPersonSignature(claim, effectiveRole, name.trim(), png!, preview));
                    setPng(null);
                    setPadKey((k) => k + 1);
                    setNameEdit(null);
                  })
                }
              >
                서명 저장(암호화)
              </Button>
            </>
          ) : (
            <Notice tone="info">모든 역할의 서명을 받았습니다.</Notice>
          )}
          {!availableRoles.length && valid.length && !claim.targets.length ? (
            <Notice tone="warning">청구할 보험사를 고른 뒤 서명 완료로 표시할 수 있습니다.</Notice>
          ) : null}
          {!availableRoles.length && valid.length && claim.targets.length ? (
            <Button
              variant="secondary"
              loading={busy}
              onClick={() =>
                void run(
                  async () =>
                    void (await transition({ id: claim.id, body: { to: 'signed', version: claim.version } }).unwrap()),
                )
              }
            >
              서명 완료로 표시
            </Button>
          ) : null}
        </>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}

/** 첨부(작성 중에만 바꿀 수 있음 — 서명 뒤에는 DB가 잠근다). 합계 50장 */
function AttachmentsPanel({ claim }: { claim: ClaimDetail }) {
  const dispatch = useAppDispatch();
  const list = useListAttachmentsQuery({ id: claim.id });
  const [reorder] = useReorderAttachmentsMutation();
  const [remove] = useRemoveAttachmentMutation();
  const editable = claim.status === 'draft';
  const [kind, setKind] = useState<AttachmentKind>('document');
  const [scan, setScan] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  const items = list.data?.items ?? [];
  const move = (i: number, d: -1 | 1) => {
    const ids = items.map((x) => x.id);
    [ids[i], ids[i + d]] = [ids[i + d]!, ids[i]!];
    void run(async () => void (await reorder({ id: claim.id, body: { ids } }).unwrap()));
  };
  if (!editable && items.length === 0) return null;
  return (
    <Panel
      title="첨부"
      actions={
        <Badge tone={(list.data?.totalPages ?? 0) > ATTACHMENT_MAX_PAGES ? 'danger' : 'neutral'}>
          {list.data?.totalPages ?? 0}/{ATTACHMENT_MAX_PAGES}장
        </Badge>
      }
    >
      {items.length ? (
        <ol className={page.list} aria-label="첨부 목록">
          {items.map((a, i) => (
            <li key={a.id} className={page.spread}>
              <span>
                {i + 1}. {ATTACHMENT_KIND_LABELS[a.kind]} · {a.pageCount}장{a.imageMode === 'scan' ? ' · 스캔' : ''}
              </span>
              {editable ? (
                <span className={page.pager}>
                  <Button
                    variant="ghost"
                    aria-label={`${i + 1}번 위로`}
                    disabled={i === 0 || busy}
                    onClick={() => move(i, -1)}
                  >
                    ↑
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`${i + 1}번 아래로`}
                    disabled={i === items.length - 1 || busy}
                    onClick={() => move(i, 1)}
                  >
                    ↓
                  </Button>
                  <Button
                    variant="ghost"
                    aria-label={`${i + 1}번 삭제`}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => void (await remove({ id: claim.id, attachmentId: a.id }).unwrap()))
                    }
                  >
                    삭제
                  </Button>
                </span>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {editable ? (
        <>
          <Select
            label="첨부 종류"
            options={(Object.keys(ATTACHMENT_KIND_LABELS) as AttachmentKind[]).map((k) => ({
              value: k,
              label: ATTACHMENT_KIND_LABELS[k],
            }))}
            value={kind}
            onValueChange={(v) => v && setKind(v as AttachmentKind)}
          />
          <Checkbox label="스캔처럼 흑백으로 보내기" checked={scan} onCheckedChange={setScan} />
          <label className={page.fileLabel}>
            <span>사진·PDF 올리기(이 기기에서 암호화)</span>
            <input
              type="file"
              accept="image/jpeg,image/png,application/pdf"
              multiple
              disabled={busy}
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = '';
                void run(async () => {
                  for (const f of files) await dispatch(uploadAttachment(claim, f, kind, scan ? 'scan' : 'original'));
                });
              }}
            />
          </label>
          {busy ? <p role="status">암호화해 올리는 중…</p> : null}
        </>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
