import { useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { roleCan } from '@inzent/shared';
import { operationError } from '../../../platform/api/operationError';
import { Badge, Button, Notice, Panel, RadioGroup, TextField, useToast } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { ATTACHMENT_MAX_BYTES, ATTACHMENT_MIMES, claimsApi } from '../../claims';
import { errorOf } from '../../../platform/api/errors';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { useGetClaimDeliveryQuery } from '../api';
import { canSharePdf, copyText, downloadPdf, sharePdf } from '../browser';
import { openDeliveryPdf, recordTargetOutcome, sendTargetFax, unconfirmedFaxOf, uploadEvidence } from '../flows';
import {
  faxGuideOf,
  faxKeyMissingText,
  faxNeedsConfirmation,
  faxResultText,
  newRequestNo,
  pdfFileName,
  receiverNumberError,
  type InsurerInfo,
} from '../model';
import styles from './delivery.module.css';

/** 청구서 PDF가 만들어진 뒤(document_ready) 보낸 뒤까지 보여 준다 */
const VISIBLE = ['document_ready', 'sending', 'sent', 'partially_failed', 'failed'];

type Target = NonNullable<ReturnType<typeof useGetClaimDeliveryQuery>['data']>['targets'][number];

const MESSAGES: Record<string, string> = {
  claim_not_sending: '청구 상태가 바뀌어 기록하지 못했습니다. 화면을 새로 확인한 뒤 다시 시도해 주세요.',
  target_not_sendable: '이 보험사는 지금 기록할 수 없는 상태입니다. 화면을 새로 확인해 주세요.',
  delivery_final: '이미 결과가 기록된 건입니다. 화면을 새로 확인해 주세요.',
  delivery_in_progress: '다른 기록이 진행 중입니다. 잠시 뒤 화면을 새로 확인해 주세요.',
  request_no_conflict: '같은 요청 번호로 다른 내용이 기록되어 있습니다. 화면을 새로 확인한 뒤 다시 시도해 주세요.',
  documents_missing: '청구서 PDF가 없습니다. 청구서를 먼저 만들어 주세요.',
  fax_unavailable:
    '팩스 키가 등록되지 않아 자동 전송을 쓸 수 없습니다. 팩스 앱으로 보내거나 PDF를 받아 직접 보내고 결과를 기록해 주세요.',
};
const messageOf = (e: unknown) => {
  const v = errorOf(e);
  return MESSAGES[v.code] ?? v.message;
};

/**
 * 수동 발송(D-053 T2-5, FN-065·041): 이 기기에서 복호화한 청구서 PDF를 받아(다운로드·공유) 직접 보내고, 결과를 기록한다.
 * 서버는 보내지 않는다. PDF 평문은 메모리 Blob URL로만 쓰고 저장소·서버로 보내지 않는다.
 */
export function DeliveryPanel({ claimId }: { claimId: string }) {
  const claim = claimsApi.endpoints.getClaim.useQuery({ id: claimId });
  const delivery = useGetClaimDeliveryQuery({ claimId }, { skip: !claim.data || !VISIBLE.includes(claim.data.status) });
  const insurers = claimsApi.endpoints.listInsurers.useQuery(
    { line: claim.data?.line ?? 'non_life' },
    { skip: !claim.data || !VISIBLE.includes(claim.data.status) },
  );
  const me = useAppSelector((s) => selectSession(s).me);
  const active = useAppSelector(selectActiveMembership);
  const canRegisterFax = !!active && roleCan(active.role, 'tenant.settings');
  const c = claim.data;
  if (!c || !VISIBLE.includes(c.status)) return null;
  const isOwner = c.ownerUserId === me?.user.id;
  return (
    <section className={styles.stack} aria-labelledby="delivery-h">
      <h2 id="delivery-h" className={page.subtitle}>
        청구서 보내기
      </h2>
      <p className={styles.muted}>
        {delivery.data?.faxAutoSend
          ? '팩스로 보내기를 누르면 이 기기에서 푼 청구서 PDF를 팩스 업체로 바로 보냅니다(서버에 저장하지 않음). 팩스를 쓸 수 없는 보험사는 PDF를 받아 직접 보내고 결과를 기록합니다.'
          : '청구서 PDF를 받아 보험사에 직접 보내고(팩스 등), 보낸 결과를 여기에 기록합니다. 서버는 청구서를 보내지 않으며 PDF는 이 기기에서만 풀립니다.'}
      </p>
      {isOwner && delivery.data && !delivery.data.faxAutoSend ? (
        // 자동 전송만 막힌다: 팩스 앱(모바일팩스 등)으로 보내기·PDF 받기는 그대로 쓴다
        <Notice tone="warning">
          {faxKeyMissingText(active?.kind, canRegisterFax)}
          {canRegisterFax ? (
            <>
              {' '}
              <Link to="/organization">팩스 키 등록하러 가기</Link>
            </>
          ) : null}
        </Notice>
      ) : null}
      {!isOwner ? <Notice tone="info">담당 설계사의 기기에서만 청구서를 받고 결과를 기록할 수 있습니다.</Notice> : null}
      {delivery.isError ? (
        <Notice tone="danger" role="alert">
          {messageOf(delivery.error)}
        </Notice>
      ) : null}
      {delivery.data?.targets.map((t) => {
        const ct = c.targets.find((x) => x.seq === t.seq);
        return (
          <TargetCard
            key={t.claimTargetId}
            claimId={c.id}
            claimStatus={c.status}
            claimNo={c.claimNo}
            ownerUserId={c.ownerUserId}
            isOwner={isOwner}
            name={ct?.insurerName ?? `보험사 ${t.insurerId}`}
            snapshotFax={ct?.faxNumber ?? null}
            insurer={insurers.data?.items.find((i) => i.id === t.insurerId)}
            target={t}
            autoFax={delivery.data?.faxAutoSend === true}
            refresh={() => void delivery.refetch()}
          />
        );
      })}
    </section>
  );
}

function TargetCard({
  claimId,
  claimStatus,
  claimNo,
  ownerUserId,
  isOwner,
  name,
  snapshotFax,
  insurer,
  target,
  autoFax,
  refresh,
}: {
  claimId: string;
  claimStatus: string;
  claimNo: number;
  ownerUserId: string;
  isOwner: boolean;
  name: string;
  snapshotFax: string | null;
  insurer: InsurerInfo | undefined;
  target: Target;
  /** 팩스 자동 전송(팝빌)이 설정돼 있다 */
  autoFax: boolean;
  refresh: () => void;
}) {
  const dispatch = useAppDispatch();
  const toast = useToast();
  const ensureStepUp = useStepUp();
  const guide = faxGuideOf(insurer, snapshotFax);
  const [pdfBusy, setPdfBusy] = useState<'download' | 'share' | null>(null);
  const [outcome, setOutcome] = useState<'delivered' | 'failed'>('delivered');
  // 손대기 전에는 안내의 고정 번호를 따른다(보험사 정보가 늦게 와도 빈 번호로 보내지 않게). 지운 것도 손댄 것으로 본다
  const [typedNumber, setNumber] = useState<string | null>(null);
  const number = typedNumber ?? (guide.kind === 'fixed' ? guide.number : '');
  const fileInput = useRef<HTMLInputElement>(null);
  /** 증빙 파일을 고를 때마다 올린다(이름·크기·수정 시각이 같은 다른 파일도 다른 선택으로 본다) */
  const evidenceRev = useRef(0);
  const [note, setNote] = useState('');
  const [evidence, setEvidence] = useState<File | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [justRecorded, setJustRecorded] = useState<'delivered' | 'failed' | null>(null);
  // 같은 내용으로 다시 누르면(네트워크 오류 뒤 재시도) 같은 requestNo를 써서 서버가 재생한다. 내용이 바뀌면 새로 만든다.
  const req = useRef<{ sig: string; no: string; fileId: string | null }>({ sig: '', no: '', fileId: null });

  // 팩스 자동 전송: 응답을 잃은 재시도는 같은 requestNo 로(서버가 다시 보내지 않는다), 확실한 응답 뒤에는 새로 만든다
  const faxReq = useRef('');
  const [faxBusy, setFaxBusy] = useState(false);

  const last = target.transmissions[target.transmissions.length - 1];
  const unconfirmed = last?.channel === 'popbill_fax' && faxNeedsConfirmation(last.vendorResultCode);
  const [notReceived, setNotReceived] = useState<string | null>(null);
  const done = target.status === 'delivered' && !unconfirmed;
  const inFlight = target.status === 'queued' || target.status === 'sending';
  const canRecord = isOwner && (target.status === 'document_ready' || target.status === 'failed');
  const fileName = pdfFileName(claimNo, name);

  const withPdf = async (kind: 'download' | 'share') => {
    if (!target.documentFileId) return;
    setError(null);
    setPdfBusy(kind);
    try {
      // 팩스 앱(모바일팩스 등)은 API가 없어 번호를 넘길 수 없다 — 공유 전에 번호를 복사해 두면 앱에서 붙여 넣기만 하면 된다
      const copied = kind === 'share' && guide.kind === 'fixed' && (await copyText(guide.number));
      const bytes = await dispatch(openDeliveryPdf(target.documentFileId));
      if (kind === 'download') {
        downloadPdf(bytes, fileName);
        return;
      }
      const r = await sharePdf(bytes, fileName, `청구서 ${name}`, guide.kind === 'fixed' ? guide.number : undefined);
      if (r === 'shared' && guide.kind === 'fixed')
        toast.show({
          tone: 'info',
          title: copied
            ? '팩스 번호를 복사해 두었습니다. 팩스 앱에서 붙여 넣어 보낸 뒤 아래에 결과를 기록해 주세요.'
            : `팩스 앱에서 ${guide.number}로 보낸 뒤 아래에 결과를 기록해 주세요.`,
        });
      // 'cancelled' 는 닫음과 '공유할 곳 없음'을 구분하지 못한다 — 자동으로 받지 않고 받기 길을 알려 준다
      if (r === 'cancelled')
        toast.show({ tone: 'info', title: '공유하지 않았습니다. 공유할 곳이 없으면 PDF 받기를 눌러 주세요.' });
      if (r === 'unsupported') {
        downloadPdf(bytes, fileName);
        toast.show({ tone: 'info', title: '이 기기에서는 공유할 수 없어 파일로 받았습니다.' });
      }
    } catch (e) {
      setError(operationError(e, MESSAGES));
    } finally {
      setPdfBusy(null);
    }
  };

  const sendFax = async () => {
    if (!target.documentFileId) return;
    setError(null);
    // 청구가 sending이 아니면 이 전송이 전송 시작이다(2단계 인증 필요)
    if (claimStatus !== 'sending' && !(await ensureStepUp()))
      return setError('팩스를 보내려면 2단계 인증이 필요합니다.');
    setFaxBusy(true);
    try {
      // 새로 보내기 전에 다른 창에서 보낸 팩스가 수신 확인 필요(506·517)로 끝났는지 서버에서 다시 본다. 확인 표시는 이 화면에만
      // 있는 상태라 서버가 막지 못한다: 확인하지 않은 결과가 있으면 보내지 않는다(같은 팩스를 두 번 보내지 않게)
      if (!faxReq.current) {
        const pending = await dispatch(unconfirmedFaxOf(claimId, target.claimTargetId));
        if (pending && pending !== notReceived)
          return setError(
            '먼저 보낸 팩스의 수신 여부를 보험사에 확인해 주세요. 받지 못했으면 확인 뒤 다시 보낼 수 있습니다.',
          );
      }
      faxReq.current ||= newRequestNo();
      const r = await dispatch(
        sendTargetFax({
          claimId,
          targetId: target.claimTargetId,
          fileId: target.documentFileId,
          requestNo: faxReq.current,
        }),
      );
      faxReq.current = '';
      if (faxNeedsConfirmation(r.vendorResultCode)) {
        setError('보험사에 팩스 수신 여부를 확인해 주세요.');
      } else if (r.status === 'failed' || r.status === 'canceled') {
        setError(r.status === 'failed' ? faxResultText(r.vendorResultCode) : '팩스 전송이 취소됐습니다.');
      } else if (r.status === 'delivered') {
        toast.show({ tone: 'success', title: '팩스 전송이 완료됐습니다.' });
      } else {
        toast.show({
          tone: 'info',
          title:
            r.status === 'queued'
              ? '팩스 업체의 응답을 기다리고 있습니다. 결과는 몇 분 안에 이 화면에 표시됩니다.'
              : '팩스 업체가 접수했습니다. 결과는 몇 분 안에 이 화면에 표시됩니다.',
        });
      }
    } catch (e) {
      // 서버가 답한 오류(거절·규칙 위반)면 다음 시도는 새 요청이다. 네트워크 오류는 같은 요청 번호로 다시 보낸다
      if (errorOf(e).code !== 'network') faxReq.current = '';
      setError(operationError(e, MESSAGES));
    } finally {
      setFaxBusy(false);
    }
  };

  const copy = async (v: string) =>
    toast.show(
      (await copyText(v))
        ? { tone: 'success', title: '번호를 복사했습니다.' }
        : { tone: 'warning', title: '복사하지 못했습니다. 번호를 길게 눌러 복사해 주세요.' },
    );

  const submit = async () => {
    setError(null);
    const trimmed = number.trim();
    // customer_issued는 받은 번호가 기록의 핵심이라 성공 기록에는 필수, 그 밖에는 적었을 때만 형식을 본다
    const required = guide.kind === 'customer_issued' && outcome === 'delivered';
    const ne = trimmed || required ? receiverNumberError(trimmed) : null;
    setNumberError(ne);
    if (ne) return;
    if (
      evidence &&
      (!(ATTACHMENT_MIMES as readonly string[]).includes(evidence.type) || evidence.size > ATTACHMENT_MAX_BYTES)
    )
      return setError('증빙은 JPG·PNG 사진 또는 PDF, 20MB 이하만 올릴 수 있습니다.');
    // 청구가 sending이 아니면 이 기록이 전송 시작이다(2단계 인증 필요)
    if (claimStatus !== 'sending' && !(await ensureStepUp()))
      return setError('결과를 기록하려면 2단계 인증이 필요합니다.');
    setBusy(true);
    try {
      const sig = JSON.stringify([
        target.claimTargetId,
        outcome,
        trimmed,
        note.trim(),
        evidence ? evidenceRev.current : null,
      ]);
      if (req.current.sig !== sig) req.current = { sig, no: newRequestNo(), fileId: null };
      // 올리는 사이 다른 파일을 고르면 req 가 비워진다 — 이번 기록은 시작할 때의 요청 번호·파일로 끝낸다
      const cur = req.current;
      const rev = evidenceRev.current;
      let fileId = cur.fileId;
      if (evidence && !fileId) {
        fileId = await dispatch(
          uploadEvidence(ownerUserId, evidence.type, new Uint8Array(await evidence.arrayBuffer())),
        );
        cur.fileId = fileId; // 다른 파일을 골랐으면 cur 는 이미 버려져 다음 시도에 물려지지 않는다
      }
      await dispatch(
        recordTargetOutcome({
          claimId,
          targetId: target.claimTargetId,
          requestNo: cur.no,
          outcome,
          receiverNumber: trimmed || null,
          note: note.trim() || null,
          evidenceFileId: fileId,
        }),
      );
      setJustRecorded(outcome);
      setNote('');
      // 기록하는 사이 다른 증빙을 골랐으면 그 선택은 남긴다(다음 기록에 쓴다)
      if (evidenceRev.current === rev) {
        setEvidence(null);
        if (fileInput.current) fileInput.current.value = ''; // 고른 파일 이름이 남아 다음 시도에 붙는 것처럼 보이지 않게
        req.current = { sig: '', no: '', fileId: null };
      }
    } catch (e) {
      setError(operationError(e, MESSAGES));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel as="article" aria-label={`${name} 발송`}>
      <div className={styles.actions}>
        <h3 className={page.subtitle}>{name}</h3>
        <Badge
          tone={
            unconfirmed
              ? 'warning'
              : done
                ? 'success'
                : target.status === 'failed'
                  ? 'danger'
                  : inFlight
                    ? 'info'
                    : 'neutral'
          }
        >
          {unconfirmed
            ? '수신 확인 필요'
            : done
              ? '발송 기록됨'
              : target.status === 'failed'
                ? '발송 실패 기록'
                : inFlight
                  ? '팩스 전송 중'
                  : '발송 전'}
        </Badge>
      </div>

      {unconfirmed ? (
        <Notice tone="warning">
          팩스 수신 여부를 확인할 수 없습니다. 보험사에 먼저 확인해 주세요.{' '}
          {canRecord
            ? '받았다면 성공으로 기록하고, 받지 못했을 때만 다시 보내 주세요.'
            : '이전 전송 기록만으로는 수신을 확정할 수 없습니다.'}
          {canRecord && autoFax && guide.kind === 'fixed' && notReceived !== last.id ? (
            <Button variant="secondary" onClick={() => setNotReceived(last.id)}>
              보험사에 미수신 확인함
            </Button>
          ) : null}
        </Notice>
      ) : null}
      {autoFax &&
      canRecord &&
      guide.kind === 'fixed' &&
      target.documentFileId &&
      (!unconfirmed || notReceived === last.id) ? (
        <div className={styles.actions}>
          <Button loading={faxBusy} disabled={pdfBusy !== null} onClick={() => void sendFax()}>
            팩스로 보내기
          </Button>
          <span className={page.hint}>{guide.number}로 보냅니다</span>
        </div>
      ) : null}
      {inFlight && last?.channel === 'popbill_fax' ? (
        <Notice tone="info" role="status">
          {Date.now() - Date.parse(last.recordedAt) > 15 * 60_000
            ? '팩스 결과 확인이 지연되고 있습니다. 다시 보내기 전에 보험사에 수신 여부를 확인해 주세요.'
            : '팩스를 보내는 중입니다. 결과는 보통 몇 분 안에 표시됩니다.'}{' '}
          <Button variant="ghost" onClick={refresh}>
            결과 새로 보기
          </Button>
        </Notice>
      ) : null}
      {!unconfirmed && target.status === 'failed' && last?.channel === 'popbill_fax' ? (
        <Notice tone="warning">
          {faxResultText(last.vendorResultCode)}. 다시 보내거나, PDF를 받아 직접 보낸 뒤 결과를 기록해 주세요.
        </Notice>
      ) : null}

      {isOwner && target.documentFileId ? (
        <div className={styles.actions}>
          <Button loading={pdfBusy === 'download'} disabled={pdfBusy !== null} onClick={() => void withPdf('download')}>
            청구서 PDF 받기
          </Button>
          {canSharePdf() ? (
            <Button
              variant="secondary"
              loading={pdfBusy === 'share'}
              disabled={pdfBusy !== null}
              onClick={() => void withPdf('share')}
            >
              {guide.kind === 'fixed' ? '팩스 앱으로 보내기' : '공유'}
            </Button>
          ) : null}
          {canSharePdf() && guide.kind === 'fixed' ? (
            <span className={page.hint}>번호를 복사하고 공유 창을 엽니다. 모바일팩스 등 팩스 앱을 고르세요.</span>
          ) : null}
        </div>
      ) : null}

      {guide.kind === 'fixed' ? (
        <div>
          <p className={styles.muted}>이 보험사의 청구 접수 팩스 번호입니다.</p>
          <div className={styles.actions}>
            <span className={styles.number} aria-label="보험사 팩스 번호">
              {guide.number}
            </span>
            <Button variant="secondary" onClick={() => void copy(guide.number)}>
              번호 복사
            </Button>
          </div>
        </div>
      ) : guide.kind === 'customer_issued' ? (
        <Notice tone="info">
          이 보험사는 공용 팩스 번호가 없습니다. 고객이 보험사 고객센터에 전화해 1회용 가상 팩스 번호를 받아야 합니다.
          고객에게 그 번호를 전달받아 보낸 뒤, 아래에 그 번호를 입력해 기록해 주세요.
          {guide.callCenter ? ` 콜센터 ${guide.callCenter}` : ''}
        </Notice>
      ) : (
        <Notice tone="warning">
          {guide.online
            ? '이 보험사는 팩스 접수 대신 보험사 앱·온라인 접수만 받습니다. 고객이 보험사 앱으로 청구하도록 안내해 주세요.'
            : '이 보험사는 지금 팩스로 보낼 수 없거나 팩스 번호를 확인하지 못했습니다.'}{' '}
          {guide.callCenter ? `콜센터 ${guide.callCenter}로 접수 방법을 확인하거나, ` : ''}
          보험사 앱·웹사이트·우편 등 다른 경로로 보낸 뒤 결과를 기록해 주세요.
        </Notice>
      )}

      {done ? (
        <Notice tone="success">
          {last?.channel === 'popbill_fax' ? '팩스 전송 완료' : '발송 기록됨'}
          {last?.receiverNumber ? ` · 보낸 곳 ${last.receiverNumber}` : ''}
          {last ? ` (${last.attempt}번째 기록)` : ''}
        </Notice>
      ) : null}
      {justRecorded === 'failed' && target.status === 'failed' ? (
        <Notice tone="warning">
          실패로 기록했습니다. 다시 보낸 뒤 이 화면에서 결과를 한 번 더 기록해 주세요(재시도).
        </Notice>
      ) : null}

      {canRecord ? (
        <Panel
          as="form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {!unconfirmed && target.status === 'failed' ? (
            <p className={styles.muted}>이전 시도가 실패로 기록되어 있습니다. 다시 보낸 뒤 새 결과를 기록해 주세요.</p>
          ) : null}
          <RadioGroup
            legend="보낸 결과"
            value={outcome}
            onValueChange={(v) => setOutcome(v as 'delivered' | 'failed')}
            options={[
              { value: 'delivered', label: '보냈습니다(성공)' },
              { value: 'failed', label: '보내지 못했습니다(실패)' },
            ]}
          />
          <TextField
            label={guide.kind === 'customer_issued' ? '받은 팩스 번호' : '보낸 곳 번호(선택)'}
            inputMode="tel"
            value={number}
            error={numberError ?? undefined}
            onChange={(e) => setNumber(e.target.value)}
            required={guide.kind === 'customer_issued' && outcome === 'delivered'}
          />
          <TextField
            label="메모(선택)"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            help="접수 확인 내용 등. 감사 기록에는 남지 않습니다."
          />
          <div>
            <label>
              발송 증빙(선택){' '}
              <input
                ref={fileInput}
                type="file"
                accept=".jpg,.jpeg,.png,.pdf"
                onChange={(e) => {
                  // 다른 파일로 바꾸면 이전 업로드 id·요청 번호를 재사용하지 않는다(검토 L1)
                  evidenceRev.current += 1;
                  req.current = { sig: '', no: '', fileId: null };
                  setEvidence(e.target.files?.[0] ?? null);
                }}
              />
            </label>
            <p className={styles.muted}>팩스 전송 확인서 사진 등. 이 기기에서 암호화해 올립니다.</p>
          </div>
          <div className={styles.actions}>
            <Button type="submit" loading={busy}>
              결과 기록
            </Button>
          </div>
        </Panel>
      ) : null}

      {!isOwner || target.documentFileId ? null : (
        <Notice tone="warning">청구서 PDF가 없습니다. 청구 상세에서 청구서를 먼저 만들어 주세요.</Notice>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
