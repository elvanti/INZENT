import { isOpenLink, useLinkExpiry } from '../../../platform/useLinkExpiry';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { inPersonSignPreview, SIGNING_LINK_STATUS_LABELS, type SigningLinkStatus } from '@yuzu/shared';
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  ChevronLeftIcon,
  Dialog,
  Menu,
  Notice,
  Panel,
  Select,
  TextField,
  useToast,
  type MenuItem,
} from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { PARTY_ROLE_LABELS, SignaturePad } from '../../sign';
import { useAppDispatch } from '../../../state/store';
import {
  useDeleteClaimMutation,
  useGetClaimQuery,
  useIssueSigningLinkMutation,
  useListClaimPartiesQuery,
  useListAttachmentsQuery,
  useListSignaturesQuery,
  useListSigningLinksQuery,
  useRecipientKeysQuery,
  useRemoveAttachmentMutation,
  useReorderAttachmentsMutation,
  useRevokeSigningLinkMutation,
  useTransitionClaimMutation,
} from '../api';
import { saveClaim, saveInPersonSignature, uploadAttachment } from '../flows';
import { ATTACHMENT_KIND_LABELS, ATTACHMENT_MAX_PAGES } from '../model/attachments';
import { errorOf } from '../../../platform/api/errors';
import {
  claimHistory,
  claimSubLine,
  claimTask,
  dayTimeLabel,
  DEFAULT_VIEW,
  LIST_STATUS_LABELS,
  LIST_STATUS_TONES,
  monthDay,
  namesText,
  parseView,
  type ClaimView,
} from '../model/progress';
import { ClaimSteps } from './ClaimSteps';
import { generatedApi } from '../../../platform/api/generated';
import { claimSignaturePlan } from '../model/signatures';
import { pinnedTemplate } from '../model/templates';
import type { Party } from '../model/parties';
import type { AttachmentKind, ClaimDetail } from '../model/types';
import { ClaimPdfPanel } from '../pdf/ClaimPdfPanel';
import { PartiesPanel } from './PartiesPanel';
import { NotesPanel } from './NotesPanel';
import { SigningLinkShare } from './SigningLinkShare';
import { TaskCard } from './TaskCard';
import { InsurerPicker } from './InsurerPicker';
import { ReadinessCard, type ReadyItem } from './ReadinessCard';
import { NextStepCard } from './NextStepCard';
import { ContentCard } from './ContentCard';
import { FoldCard } from './FoldCard';
import styles from './ClaimDetail.module.css';

const LINKABLE = ['draft', 'awaiting_signature'];
// 전이 표(0007 claim_status_transition): 취소는 작성 중·비대면 대기·서명 완료에서만(전송 중 취소는 전송 화면 몫)
const CANCELABLE = ['draft', 'awaiting_signature', 'signed'];
// 전이 표: 서명 대기·서명 완료 → 작성 중(서명 무효·열린 링크 회수)
const REVERTIBLE = ['awaiting_signature', 'signed'];

export interface ClaimDetailSlots {
  /** 보내기 구역(delivery feature). claims 는 delivery 화면을 직접 그리지 않는다 */
  renderDelivery?: (claimId: string) => ReactNode;
  /** 오늘 이 고객과의 약속 안내(앱이 상담 feature 에서 넣는다. 상담 → 고객 → 청구 순환 import 를 피한다) */
  renderMeeting?: (customerId: string) => ReactNode;
}

export function ClaimDetail({ id, ...slots }: { id: string } & ClaimDetailSlots) {
  const claim = useGetClaimQuery({ id });
  if (!claim.currentData && !claim.isError) return <p role="status">불러오는 중…</p>;
  // 다시 받기만 실패했으면(이전 데이터가 남아 있으면) 화면을 지우지 않는다
  if (claim.isError && !claim.currentData)
    return (
      <Notice role="alert" tone="danger">
        {errorOf(claim.error).message}
      </Notice>
    );
  return <ClaimDetailBody c={claim.currentData!} {...slots} />;
}

/** 청구 당사자 한 줄: 모두 같은 사람이면 '모두 김태현', 아니면 '피보험자 김태현 · 수익자 김민지' */
function partiesText(items: readonly Party[], insuredName: string): string {
  const byRole = new Map(items.map((p) => [p.role, p]));
  const nameOf = (p: Party | undefined, depth = 0): string | null =>
    !p ? null : p.sameAsRole && depth < 5 ? nameOf(byRole.get(p.sameAsRole), depth + 1) : (p.name ?? null);
  const named = items.map((p) => ({ role: p.role, name: nameOf(p) ?? (p.role === 'insured' ? insuredName : null) }));
  const distinct = [...new Set(named.flatMap((n) => (n.name ? [n.name] : [])))];
  if (distinct.length <= 1) return `모두 ${distinct[0] ?? insuredName}`;
  return named.flatMap((n) => (n.name ? [`${PARTY_ROLE_LABELS[n.role] ?? n.role} ${n.name}`] : [])).join(' · ');
}

/**
 * 청구 상세(시안 08 청구 상세-03): 머리(얼굴·이름·상태·한 줄 요약·[더 보기]) · 다섯 단계 · 파란 '지금 할 일' ·
 * 준비 확인 + 다음 단계 · (펼친 구역) · 청구 내용 · 메모 · 기록.
 * 첨부·당사자·서명·청구서·보내기는 창을 띄우지 않고 이 화면 안 구역으로 펼친다(?open=, 목록의 단추도 여기로 온다).
 */
function ClaimDetailBody({ c, renderDelivery, renderMeeting }: { c: ClaimDetail } & ClaimDetailSlots) {
  const navigate = useNavigate();
  const toast = useToast();
  const dispatch = useAppDispatch();
  const [transition] = useTransitionClaimMutation();
  const [remove] = useDeleteClaimMutation();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmDraft, setConfirmDraft] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [modeBusy, setModeBusy] = useState(false);
  const template = useMemo(() => pinnedTemplate(c)?.template, [c]);
  const parties = useListClaimPartiesQuery({ id: c.id });
  const attachments = useListAttachmentsQuery({ id: c.id });
  const sigs = useListSignaturesQuery({ id: c.id });
  const links = useListSigningLinksQuery({ id: c.id });
  const customer = generatedApi.useGetCustomerQuery({ id: c.insuredCustomerId ?? '' }, { skip: !c.insuredCustomerId });
  const linkItems = useLinkExpiry(links.currentData?.items);

  // 펼친 구역: 주소의 ?open= 이 먼저, 없으면 처음 열 때 상태로 정한 구역(상태가 바뀌어도 보던 구역을 닫지 않는다 — 청구서 만든 결과 등)
  const [params, setParams] = useSearchParams();
  const [initialView] = useState<ClaimView | null>(() => DEFAULT_VIEW[c.status] ?? null);
  const asked = parseView(params.get('open')) ?? initialView;
  // 서명 구역에서 서명이 끝나 상태가 넘어가면(서명 완료로 표시·문서 생성 단계로·고객 제출) 그 상태의 구역으로
  const view = asked === 'signing' && !LINKABLE.includes(c.status) ? (DEFAULT_VIEW[c.status] ?? null) : asked;
  const scrollToView = useRef(params.get('open') !== null);
  const open = (v: ClaimView | null) => {
    scrollToView.current = v !== null;
    setParams(v ? { open: v } : {}, { replace: true });
  };
  useEffect(() => {
    if (!scrollToView.current) return;
    scrollToView.current = false;
    document.getElementById('claim-view')?.scrollIntoView?.({ block: 'start' });
  }, [view]);

  const hasSigner = template?.parties.some((p) => p.signature) ?? false;
  const partyList = parties.isError ? undefined : parties.currentData;
  const plan = template && partyList ? claimSignaturePlan(template, c.values, c.accidentType, partyList) : undefined;
  // 서명 칸이 조건부(예: 친권자)뿐이라 이 청구에 필요한 서명이 없으면 서명 없는 양식처럼 문서 생성으로 간다
  const needsSignature = hasSigner && !(plan && !plan.conflict && plan.roles.length === 0);
  const canUntact = !!plan && !plan.conflict && plan.roles.length === 1 && plan.roles[0] === 'insured';
  const draft = c.status === 'draft';
  const targetNames = [...c.targets].sort((a, b) => a.seq - b.seq).map((t) => t.insurerName ?? String(t.insurerId));
  const pages = attachments.currentData?.totalPages ?? 0;
  const validSigs = (sigs.currentData?.items ?? []).filter((s) => !s.invalidatedAt);
  const nowMs = Date.now();
  const task = claimTask(
    {
      id: c.id,
      status: c.status,
      line: c.line,
      insurerNames: targetNames,
      targetCount: c.targets.length,
      attachmentCount: attachments.currentData?.items.length ?? 0,
      signExpiresAt: linkItems.find(isOpenLink)?.expiresAt ?? null,
      failedInsurerNames: c.targets.flatMap((t) =>
        t.status === 'failed' ? [t.insurerName ?? String(t.insurerId)] : [],
      ),
      faxResultCode: null,
      needsSignature,
      signMode: c.signMode,
    },
    nowMs,
  );

  const run = async (fn: () => Promise<void>, after?: () => void) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setBusy(false);
      after?.();
    }
  };
  const advance = () =>
    run(async () => void (await transition({ id: c.id, body: { to: 'signed', version: c.version } }).unwrap()));
  // 서명 대기·서명 완료 청구를 고치려면 작성 중으로 되돌린다(서명 무효·열린 링크 회수는 DB가 한다). 대상·당사자·내용 수정은 작성 중에서만 된다
  const backToDraft = () =>
    run(
      async () => {
        await transition({ id: c.id, body: { to: 'draft', version: c.version } }).unwrap();
        toast.show({ tone: 'success', title: '작성 중으로 되돌렸습니다. 받은 서명은 다시 받아야 합니다.' });
      },
      () => setConfirmDraft(false),
    );
  const cancel = () =>
    run(
      async () => {
        await transition({ id: c.id, body: { to: 'canceled', version: c.version } }).unwrap();
        toast.show({ tone: 'success', title: '청구를 취소했습니다.' });
      },
      () => setConfirmCancel(false),
    );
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
  // 서명 방식만 바꿔 저장한다(내용·민감 값은 그대로 보내지 않음). 바꾸면 서명이 무효가 되므로 받은 서명이 있으면 막는다
  const changeMode = async (signMode: 'in_person' | 'untact') => {
    setModeBusy(true);
    try {
      const saved = await dispatch(
        saveClaim({
          id: c.id,
          version: c.version,
          line: c.line,
          ownerUserId: c.ownerUserId,
          content: {
            signMode,
            insuredCustomerId: c.insuredCustomerId,
            insuredName: c.insuredName,
            accidentType: c.accidentType,
            accidentDate: c.accidentDate,
            values: c.values,
          },
        }),
      );
      if (saved.effects?.revokedLinks)
        toast.show({ tone: 'warning', title: `서명 링크 ${saved.effects.revokedLinks}건이 취소되었습니다.` });
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    } finally {
      setModeBusy(false);
    }
  };
  const modeLocked = validSigs.length
    ? '받은 서명이 있어 서명 방식을 바꿀 수 없어요. 내용 수정에서 바꿔 주세요.'
    : c.templateReviewRequired
      ? '양식이 바뀌어 내용 수정에서 먼저 확인해 주세요.'
      : null;

  const menu: MenuItem[] = [
    ...(REVERTIBLE.includes(c.status)
      ? [{ label: '작성 중으로 되돌리기', onSelect: () => setConfirmDraft(true) }]
      : []),
    ...(CANCELABLE.includes(c.status)
      ? [{ label: '청구 취소', tone: 'danger' as const, onSelect: () => setConfirmCancel(true) }]
      : []),
    ...(c.status !== 'sending'
      ? [{ label: '청구 삭제', tone: 'danger' as const, onSelect: () => setConfirmDelete(true) }]
      : []),
  ];

  const rrnStored = customer.currentData?.rrnStored;
  const ready: ReadyItem[] = [
    {
      key: 'content',
      label: '청구 내용',
      ok: !!template && !c.templateReviewRequired,
      to: draft ? `/claims/${c.id}/edit` : undefined,
    },
    {
      key: 'parties',
      label: '청구 당사자',
      ok: !hasSigner || (!!plan && !plan.conflict),
      onOpen: () => open('parties'),
    },
    {
      key: 'rrn',
      // 보험사 원본 청구서에는 뒷자리까지 13자리가 필요하다(2026-11-28). 고객 상세가 아니라 고객 수정 화면에서 넣는다
      label: '주민번호 13자리',
      ok: rrnStored === true,
      value: !c.insuredCustomerId ? '고객 연결 전' : rrnStored === false ? '입력 필요' : undefined,
      to: c.insuredCustomerId && rrnStored === false ? `/customers/${c.insuredCustomerId}/edit` : undefined,
    },
    {
      key: 'attachments',
      label: '첨부 서류',
      ok: pages > 0,
      value: pages ? `${pages}장` : '없음',
      onOpen: () => open('attachments'),
    },
    {
      key: 'insurers',
      label: '보험사',
      ok: c.targets.length > 0,
      value: c.targets.length ? namesText(targetNames) : '저장 전',
      onOpen: draft ? () => open('insurers') : undefined,
    },
  ];

  const history = claimHistory({
    createdAt: c.createdAt,
    attachments: (attachments.currentData?.items ?? []).map((a) => ({
      createdAt: a.createdAt,
      pageCount: a.pageCount,
    })),
    signatures: validSigs.map((s) => ({
      signedAt: s.signedAt,
      who: `${PARTY_ROLE_LABELS[s.partyRole] ?? s.partyRole} ${s.signerName}`,
    })),
    links: links.currentData?.items ?? [],
  });
  const lastMemo = c.memo?.trim().split('\n')[0];
  const templateOk = !!template && !c.templateReviewRequired;

  return (
    <div className={page.screen} data-control-look="soft">
      {c.insuredCustomerId ? (
        <Link to={`/customers/${c.insuredCustomerId}`} className={page.backLink}>
          <ChevronLeftIcon aria-hidden="true" />
          {c.insuredName}님 고객 화면
        </Link>
      ) : (
        <Link to="/claims" className={page.backLink}>
          <ChevronLeftIcon aria-hidden="true" />
          청구 목록
        </Link>
      )}
      <div className={styles.head} data-slot="page-header">
        <div className={page.detailHead}>
          <Avatar name={c.insuredName} size="lg" />
          <div className={page.detailTitle}>
            <h1 className={page.detailName}>
              {c.insuredName} #{c.claimNo}
            </h1>
            <Badge size="lg" tone={LIST_STATUS_TONES[c.status]}>
              {LIST_STATUS_LABELS[c.status]}
            </Badge>
            <p className={`${page.detailMeta} ${styles.meta}`}>
              {claimSubLine({ line: c.line, insurerNames: targetNames })}
            </p>
          </div>
        </div>
        {menu.length ? <Menu label="더 보기" className={styles.more} items={menu} /> : null}
      </div>
      <ClaimSteps status={c.status} />
      {draft && (c.targets.length === 0 || view === 'insurers') ? (
        <InsurerPicker key={c.targets.map((t) => t.insurerId).join(',')} claim={c} onSaved={() => open(null)} />
      ) : (
        <TaskCard
          title={task.title}
          text={task.text}
          actions={task.actions.map((a, i) => (
            <Button key={a.label} className={i === 0 ? styles.taskMain : styles.taskSub} onClick={() => open(a.view)}>
              {a.label}
            </Button>
          ))}
        />
      )}
      {c.templateReviewRequired ? (
        <Notice tone="warning">재청구 양식이 변경됐습니다. 내용 수정에서 항목을 확인하고 저장해 주세요.</Notice>
      ) : !template ? (
        <Notice tone="danger">청구에 저장된 양식을 읽을 수 없습니다.</Notice>
      ) : hasSigner && plan?.conflict ? (
        <Notice tone="warning">청구 내용과 청구 당사자의 동일인 지정이 다릅니다. 수익자 관계를 확인해 주세요.</Notice>
      ) : null}
      <div className={styles.cards}>
        <ReadinessCard items={ready} />
        <NextStepCard
          claim={c}
          needsSignature={needsSignature}
          meeting={c.insuredCustomerId && renderMeeting ? renderMeeting(c.insuredCustomerId) : null}
          modeLocked={modeLocked}
          modeBusy={modeBusy}
          onMode={(m) => void changeMode(m)}
          onOpenSigning={() => open('signing')}
          revertHint={REVERTIBLE.includes(c.status)}
        />
      </div>
      {view && view !== 'insurers' ? (
        <div id="claim-view" key={view} className={styles.view}>
          {view === 'attachments' ? <AttachmentsPanel claim={c} /> : null}
          {view === 'parties' ? <PartiesPanel key={`parties-${c.id}`} claimId={c.id} claimStatus={c.status} /> : null}
          {view === 'signing' && templateOk ? (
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
              {needsSignature ? (
                <SignaturesPanel
                  key={c.id}
                  claim={c}
                  roles={plan && !plan.conflict ? plan.roles : []}
                  parties={partyList?.items ?? []}
                />
              ) : null}
              {needsSignature && c.signMode === 'untact' && LINKABLE.includes(c.status) ? (
                <SigningLinksPanel key={'links-' + c.id} claim={c} canUntact={canUntact} checked={!!plan} />
              ) : null}
            </>
          ) : null}
          {view === 'pdf' && templateOk ? <ClaimPdfPanel claim={c} /> : null}
          {view === 'delivery' ? renderDelivery?.(c.id) : null}
        </div>
      ) : null}
      <ContentCard
        claim={c}
        template={template}
        partiesText={partiesText(partyList?.items ?? [], c.insuredName)}
        editable={draft}
      />
      <div className={styles.folds}>
        <FoldCard title="메모" summary={lastMemo || '아직 적은 메모가 없어요'}>
          <NotesPanel key={c.id} claim={c} plain />
        </FoldCard>
        <FoldCard
          title="기록"
          summary={history[0] ? `마지막: ${monthDay(history[0].at)} ${history[0].text}` : '아직 기록이 없어요'}
        >
          <ol className={styles.history} aria-label="청구 기록">
            {history.map((h, i) => (
              <li key={`${h.at}:${i}`}>
                <time dateTime={h.at}>{dayTimeLabel(h.at, nowMs)}</time>
                <span>{h.text}</span>
              </li>
            ))}
          </ol>
        </FoldCard>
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
    </div>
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
