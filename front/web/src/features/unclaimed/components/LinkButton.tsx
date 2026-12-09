import { useState } from 'react';
import QRCode from 'qrcode';
import { Badge, Button, Dialog, Notice, QrCode, type BadgeTone } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useIssueUnclaimedLinkMutation, useListUnclaimedLinksQuery, useRevokeUnclaimedLinkMutation } from '../api';
import styles from './LinkButton.module.css';

const STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  pending: { label: '고객 확인 대기', tone: 'info' },
  opened: { label: '조회 중', tone: 'info' },
  submitted: { label: '제출됨', tone: 'success' },
  expired: { label: '만료', tone: 'neutral' },
  revoked: { label: '회수됨', tone: 'neutral' },
  locked: { label: '잠김', tone: 'danger' },
};
const toDataUrl = (t: string) => QRCode.toDataURL(t, { margin: 1, width: 192 });
const when = (iso: string) => new Date(iso).toLocaleString('ko-KR', { dateStyle: 'short', timeStyle: 'short' });

/**
 * 고객 상세 머리줄의 [링크 만들기]. 누르면 조회 링크를 만들어 창에 링크·복사·QR(대면)을 보여 준다.
 * 이미 쓰는 중인 링크가 있으면 새로 만들지 않고 그 상태와 [회수]를 보여 준다.
 * 링크 원문은 만든 직후 이 창에서만 보인다(서버는 토큰 해시만 둔다).
 */
export function LinkButton({ customerId }: { customerId: string }) {
  const links = useListUnclaimedLinksQuery({ id: customerId });
  const [issue, issuing] = useIssueUnclaimedLinkMutation();
  const [revoke, revoking] = useRevokeUnclaimedLinkMutation();
  const [dialog, setDialog] = useState(false);
  const [made, setMade] = useState<{ requestId: string; link: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const latest = links.data?.items[0];
  const open = latest && (latest.status === 'pending' || latest.status === 'opened') ? latest : null;

  const start = async () => {
    setError(null);
    setCopied(false);
    setDialog(true);
    if (open) return;
    try {
      const r = await issue({ id: customerId }).unwrap();
      setMade({ requestId: r.requestId, link: r.link });
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  const cancel = async (id: string) => {
    setError(null);
    try {
      await revoke({ id }).unwrap();
      setMade(null);
      void links.refetch();
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  const shown = made && open && made.requestId === open.id ? made.link : null;

  return (
    <>
      <Button loading={issuing.isLoading} onClick={() => void start()}>
        링크 만들기
      </Button>
      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        variant="center"
        title="조회 링크"
        description="고객이 본인 휴대폰에서 진료 내역과 보험 계약을 불러와 보냅니다. 대면이면 QR을 보여 주세요. 링크는 72시간 동안 쓸 수 있습니다."
      >
        <div className={page.stack}>
          {latest ? (
            <div className={page.row}>
              <Badge tone={STATUS[latest.status]?.tone ?? 'neutral'}>
                {STATUS[latest.status]?.label ?? latest.status}
              </Badge>
              <span className={page.muted}>
                {latest.submittedAt ? `제출 ${when(latest.submittedAt)}` : `만료 ${when(latest.expiresAt)}`}
              </span>
              {open ? (
                <Button variant="secondary" loading={revoking.isLoading} onClick={() => void cancel(open.id)}>
                  회수
                </Button>
              ) : null}
            </div>
          ) : null}
          {shown ? (
            <div className={styles.share}>
              <code className={styles.link}>{shown}</code>
              <Button
                variant="secondary"
                onClick={() =>
                  void navigator.clipboard.writeText(shown).then(
                    () => setCopied(true),
                    () => setError('복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요.'),
                  )
                }
              >
                {copied ? '복사함' : '복사'}
              </Button>
              <QrCode text={shown} toDataUrl={toDataUrl} alt="고객 조회 링크 QR" />
            </div>
          ) : open ? (
            <p className={page.note}>링크 원문은 만들 때만 보입니다. 다시 보내려면 회수한 뒤 새로 만들어 주세요.</p>
          ) : issuing.isLoading ? (
            <p role="status">링크를 만드는 중…</p>
          ) : !error ? (
            <Button onClick={() => void start()}>새 링크 만들기</Button>
          ) : null}
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
