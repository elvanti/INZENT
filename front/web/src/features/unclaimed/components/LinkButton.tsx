import { useState } from 'react';
import QRCode from 'qrcode';
import { Badge, Button, Dialog, Notice, QrCode, type BadgeTone } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { CouponLine } from '../../coupons';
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
/** 카카오톡 등으로 보낼 안내문. 고객 이름·주민번호 등은 넣지 않는다(메신저 서버에 남는다) */
export const linkMessage = (link: string) =>
  `[미청구 보험금 조회]\n담당 설계사가 보낸 조회 링크입니다. 링크를 눌러 본인 확인 뒤 진료 내역과 보험 계약을 불러와 주세요. 72시간 동안 쓸 수 있습니다.\n${link}`;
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
  const [sent, setSent] = useState<string | null>(null);
  // 관계 탭 등에서 고객을 옮겨도 이 부품이 남는다: 이전 고객 목록(data)·만든 링크·창을 쓰지 않는다
  const [forCustomer, setForCustomer] = useState(customerId);
  if (forCustomer !== customerId) {
    setForCustomer(customerId);
    setMade(null);
    setDialog(false);
    setError(null);
    setCopied(false);
    setSent(null);
  }
  const listed = links.currentData !== undefined;
  const latest = links.currentData?.items[0];
  const open = latest && (latest.status === 'pending' || latest.status === 'opened') ? latest : null;

  const start = async () => {
    setError(null);
    setCopied(false);
    setSent(null);
    setDialog(true);
    if (open) return;
    // 이 고객 목록을 받기 전에는 만들지 않는다(쓰는 중인 링크가 있는지 모른다)
    if (!listed) return setError(errorOf(links.error).message);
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

  /**
   * 휴대폰(공유 기능이 있는 브라우저)은 공유 창에서 카카오톡을 고른다. PC 는 안내문+링크를 복사해 카카오톡 채팅창에 붙여 넣는다.
   * 카카오 SDK 는 외부 스크립트라 쓰지 않는다(CSP)
   */
  const toKakao = async (link: string) => {
    setError(null);
    const text = linkMessage(link);
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: '미청구 보험금 조회', text });
        setSent('공유 창에서 카카오톡을 골라 고객에게 보내 주세요.');
        return;
      } catch (e) {
        // 사용자가 닫음: 아무것도 하지 않는다. 그 밖의 실패는 복사로 넘어간다
        if (e instanceof DOMException && e.name === 'AbortError') return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      setSent('안내문과 링크를 복사했습니다. 카카오톡에서 고객 채팅방을 열고 붙여 넣어 주세요.');
    } catch {
      setError('복사하지 못했습니다. 링크를 길게 눌러 복사해 주세요.');
    }
  };

  return (
    <>
      <Button loading={issuing.isLoading} disabled={!listed && !links.isError} onClick={() => void start()}>
        링크 만들기
      </Button>
      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        variant="center"
        title="조회 링크"
        description="고객이 본인 휴대폰에서 진료 내역과 보험 계약을 불러와 보냅니다. 카카오톡으로 보내거나, 대면이면 QR을 보여 주세요. 링크는 72시간 동안 쓸 수 있습니다."
      >
        <div className={page.stack}>
          <CouponLine />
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
              <Button onClick={() => void toKakao(shown)}>카카오톡으로 보내기</Button>
              {sent ? (
                <p className={page.note} role="status">
                  {sent}
                </p>
              ) : null}
              <QrCode text={shown} toDataUrl={toDataUrl} alt="고객 조회 링크 QR" />
            </div>
          ) : open ? (
            <p className={page.note}>링크 원문은 만들 때만 보입니다. 다시 보내려면 회수한 뒤 새로 만들어 주세요.</p>
          ) : issuing.isLoading ? (
            <p role="status">링크를 만드는 중…</p>
          ) : (
            // 쿠폰이 없어 실패했어도 창 안에서 충전·구매 뒤 다시 누를 수 있게 버튼을 남긴다
            <Button onClick={() => void start()}>{error ? '다시 만들기' : '새 링크 만들기'}</Button>
          )}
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
