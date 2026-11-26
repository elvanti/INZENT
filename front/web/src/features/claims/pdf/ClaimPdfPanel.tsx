import { useState, type ReactNode } from 'react';
import { operationError } from '../../../platform/api/operationError';
import { Link } from 'react-router';
import { Button, Notice } from '@bozone/ui';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import styles from '../components/claims.module.css';
import type { ClaimDetail } from '../model/types';
import type { ClaimDocumentsResult } from './flow';
import { loadClaimFont } from './font';

/**
 * 청구서 PDF 만들기(D-053 T2-4, FN-040): 서명이 끝난 청구에서 이 기기가 보험사별 청구서(첨부 포함)를 만들어 암호화 저장하고
 * 문서 준비(document_ready)로 바꾼다. 2단계 인증과 이 기기 키가 필요하다. 만든 PDF 평문은 화면 상태에도 남기지 않는다.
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReactNode>(null);
  const [done, setDone] = useState<ClaimDocumentsResult | null>(null);
  if (claim.status !== 'signed' && !done) return null;
  const isOwner = claim.ownerUserId === me?.user.id;
  const keyReady = Boolean(me?.security.totpEnabled && me.security.sessionDeviceId);

  const make = async () => {
    setError(null);
    if (!(await ensureStepUp())) return setError('청구서를 만들려면 2단계 인증이 필요합니다.');
    setBusy(true);
    try {
      // PDF 조립(pdf-lib·fontkit)은 이 버튼을 누를 때만 필요하다 — 별도 청크로 지연 로드해 초기 번들에서 뺀다.
      const { generateClaimDocuments } = await import('./flow');
      setDone(await dispatch(generateClaimDocuments(claim, { loadFont })));
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.panel} aria-labelledby="pdf-h">
      <h2 id="pdf-h" className={styles.subtitle}>
        청구서 PDF
      </h2>
      {done ? (
        <Notice tone="success">
          청구서 {done.documents.length}부를 만들어 암호화해 저장했습니다(
          {done.documents.map((d) => `${d.pageCount}쪽`).join(', ')}).
        </Notice>
      ) : (
        <>
          <p className={styles.muted}>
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
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </section>
  );
}
