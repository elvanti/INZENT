import { isOpenLink, useLinkExpiry } from '../../../platform/useLinkExpiry';
import { useState } from 'react';
import QRCode from 'qrcode';
import { Badge, Button, Dialog, LinkShare, Notice, QrCode, SendIcon, type BadgeTone } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { CouponLine } from '../../coupons';
import { useIssueUnclaimedLinkMutation, useListUnclaimedLinksQuery, useRevokeUnclaimedLinkMutation } from '../api';
import { generatedApi } from '../../../platform/api/generated';
import { preloadKakao, shareLinkToKakao } from '../../../platform/kakao';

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
 * 고객 상세 머리줄의 [조회 링크 보내기](이미 보낸 적이 있으면 [조회 링크 다시 보내기], 시안 08). 누르면 조회 링크를 만들어 창에 링크·복사·QR(대면)을 보여 준다.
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
  // 문자 받는 번호. 고객 상세가 이미 받아 둔 것을 쓴다
  const phone = generatedApi.useGetCustomerQuery({ id: customerId }).currentData?.phone ?? null;
  // 관계 탭 등에서 고객을 옮겨도 이 부품이 남는다: 이전 고객 목록(data)·만든 링크·창을 쓰지 않는다
  const [forCustomer, setForCustomer] = useState(customerId);
  if (forCustomer !== customerId) {
    setForCustomer(customerId);
    setMade(null);
    setDialog(false);
    setError(null);
  }
  const listed = links.currentData !== undefined;
  const latest = useLinkExpiry(links.currentData?.items)[0];
  const open = latest && isOpenLink(latest) ? latest : null;

  const start = async () => {
    setError(null);
    setDialog(true);
    preloadKakao();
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

  return (
    <>
      <Button
        variant="outline"
        icon={<SendIcon />}
        loading={issuing.isLoading}
        disabled={!listed && !links.isError}
        onClick={() => void start()}
      >
        {links.currentData?.items.length ? '조회 링크 다시 보내기' : '조회 링크 보내기'}
      </Button>
      <Dialog
        open={dialog}
        onOpenChange={setDialog}
        variant="center"
        title="조회 링크"
        description="고객이 본인 휴대폰에서 진료 내역과 보험 계약을 불러와 보냅니다. 카카오톡·문자로 보내거나, 대면이면 QR을 보여 주세요. 링크는 72시간 동안 쓸 수 있습니다."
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
            <div className={page.stack}>
              <LinkShare
                link={shown}
                message={linkMessage(shown)}
                title="미청구 보험금 조회"
                phone={phone}
                sendKakao={() =>
                  shareLinkToKakao({
                    link: shown,
                    title: '보험 가입내역·미청구 보험금 조회',
                    description:
                      '담당 설계사가 보낸 조회 링크입니다. 눌러서 본인 확인 뒤 진행해 주세요. 72시간 동안 쓸 수 있습니다.',
                  })
                }
              />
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
