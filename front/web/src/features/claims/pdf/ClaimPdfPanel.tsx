import { useState, type ReactNode } from 'react';
import { errorOf } from '../../../platform/api/errors';
import { operationError } from '../../../platform/api/operationError';
import { Link } from 'react-router';
import { Button, Notice, Panel, Dialog } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { useTransitionClaimMutation } from '../api';
import { SupplementRequired, SignaturesMissing } from './review';
import type { ClaimDetail } from '../model/types';
import type { ClaimDocumentsResult } from './flow';
import { loadClaimFont } from './font';

/**
 * 청구서 PDF 만들기(D-053 T2-4, FN-040): 서명이 끝난 청구에서 이 기기가 보험사별 청구서(첨부 포함)를 만들어 암호화 저장하고
 * 문서 준비(document_ready)로 바꾼다. 이 기기 키와 로그인 때 한 2단계 인증이면 된다(만들 때마다 다시 묻지 않는다, 2026-12-15 사용자 결정).
 * 만든 PDF 평문은 화면 상태에도 남기지 않는다.
 */
export function ClaimPdfPanel({
  claim,
  loadFont = loadClaimFont,
}: {
  claim: ClaimDetail;
  loadFont?: () => Promise<Uint8Array>;
}) {
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const me = useAppSelector((s) => selectSession(s).me);
  const [transition] = useTransitionClaimMutation();
  const [retryDraft, setRetryDraft] = useState(false);
  const [confirmDraft, setConfirmDraft] = useState(false);
  const [supplement, setSupplement] = useState<SupplementRequired | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [done, setDone] = useState<ClaimDocumentsResult | null>(null);
  if (claim.status !== 'signed' && !done) return null;
  const isOwner = claim.ownerUserId === me?.user.id;
  const keyReady = Boolean(me?.security.totpEnabled && me.security.sessionDeviceId);

  const toDraft = async () => {
    setBusy(true);
    try {
      await transition({ id: claim.id, body: { to: 'draft', version: claim.version } }).unwrap();
      setError(null);
      setRetryDraft(false);
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
      setConfirmDraft(false);
    }
  };
  const make = async (confirmedSupplement?: string) => {
    setRetryDraft(false);
    setSupplement(null);
    setError(null);
    setBusy(true);
    try {
      // PDF 조립(pdf-lib·fontkit)은 이 버튼을 누를 때만 필요하다 — 별도 청크로 지연 로드해 초기 번들에서 뺀다.
      const { generateClaimDocuments } = await import('./flow');
      const run = () =>
        dispatch(generateClaimDocuments(claim, { loadFont, ...(confirmedSupplement ? { confirmedSupplement } : {}) }));
      try {
        setDone(await run());
      } catch (e) {
        // 이 세션에 2단계 인증 기록이 아예 없을 때만 서버가 mfa_required 로 거절한다 → 본인 확인 뒤 한 번만 다시
        if (errorOf(e).code !== 'mfa_required') throw e;
        if (!(await ensureStepUp({ force: true }))) return setError('청구서를 만들려면 2단계 인증이 필요합니다.');
        setDone(await run());
      }
    } catch (e) {
      if (e instanceof SupplementRequired) setSupplement(e);
      else {
        setRetryDraft(
          e instanceof SignaturesMissing || ['party_conflict', 'signatures_missing'].includes(errorOf(e).code),
        );
        setError(operationError(e));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="청구서 PDF">
      {done ? (
        <Notice tone="success">
          청구서 {done.documents.length}부를 만들어 암호화해 저장했습니다(
          {done.documents.map((d) => `${d.pageCount}쪽`).join(', ')}).
        </Notice>
      ) : (
        <>
          <p className={page.muted}>
            이 기기에서 청구 내용·서명·첨부를 복호화해 보험사별 청구서를 만들고, 암호화해 저장합니다. 서버는 내용을 볼
            수 없습니다.
          </p>
          {!isOwner ? (
            <Notice tone="info">담당 설계사만 청구서를 만들 수 있습니다. 담당 설계사의 기기에서 만들어 주세요.</Notice>
          ) : keyReady ? (
            <Button loading={busy} onClick={() => void make()}>
              청구서 PDF 만들기
            </Button>
          ) : (
            <Notice tone="warning">
              청구서를 만들려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다. <Link to="/security">보안 설정</Link>
            </Notice>
          )}
        </>
      )}
      {supplement ? (
        <Notice role="alert" tone="warning">
          <p>{supplement.message}</p>
          <ul>
            {supplement.notices.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
          <p>별지를 선택하면 해당 행을 해당 보험사 원본 뒤에 추가합니다. 기존 첨부도 함께 들어갑니다.</p>
          <Button loading={busy} onClick={() => void make(supplement.key)}>
            별지를 추가해 PDF 만들기
          </Button>
          <Button variant="secondary" onClick={() => setSupplement(null)}>
            취소
          </Button>
        </Notice>
      ) : null}
      {retryDraft ? (
        <>
          <Button variant="secondary" onClick={() => setConfirmDraft(true)}>
            작성 중으로 돌아가기
          </Button>
          <Dialog
            open={confirmDraft}
            onOpenChange={setConfirmDraft}
            title="서명을 다시 받을까요?"
            description="작성 중으로 돌아가면 기존 서명이 무효가 됩니다. 당사자와 서명 방식을 확인한 뒤 다시 서명해 주세요."
            footer={
              <>
                <Button variant="secondary" onClick={() => setConfirmDraft(false)}>
                  취소
                </Button>
                <Button loading={busy} onClick={() => void toDraft()}>
                  작성 중으로 변경
                </Button>
              </>
            }
          />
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
