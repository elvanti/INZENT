import { useEffect, useMemo, type ReactNode } from 'react';
import { selectSession } from '../../../state/sessionSlice';
import { useAppSelector } from '../../../state/store';
import { useListUnclaimedLinksQuery } from '../api';
import { manwon, unclaimedAmount } from '../model/amount';
import { judgeDisclosure } from '../model/disclosureItems';
import { cachedSummary, putSummary } from '../model/summaryCache';
import { useCustomerSubmission } from '../useCustomerSubmission';
import { useUnclaimed } from '../useUnclaimed';

/**
 * 고객 목록 할 일 줄의 '미청구 48만원 · 알릴의무 2건'(2026-12-26 사용자 결정: 브라우저에서 풀기).
 * 이 기기 키로 그 고객 제출본·판정 결정을 풀어 계산한다. 서버는 지금처럼 내용을 모른다.
 * 본인 확인 창은 띄우지 않는다(목록을 열 때 고객마다 묻지 않게). 풀지 못하면 fallback 을 그대로 보인다.
 */
export function UnclaimedTodo({ customerId, fallback }: { customerId: string; fallback: ReactNode }) {
  const links = useListUnclaimedLinksQuery({ id: customerId });
  // 다른 계정·조직으로 바뀐 뒤에는 이전 세션의 요약을 쓰지 않는다
  const me = useAppSelector(selectSession).me;
  const owner = `${me?.user.id ?? ''}|${me?.activeTenantId ?? ''}`;
  const fileId = links.currentData?.items.find((l) => l.status === 'submitted' && l.inputFileId)?.inputFileId ?? null;
  if (!fileId) return <>{fallback}</>;
  const cached = cachedSummary(owner, customerId, fileId);
  if (cached) return <>{cached}</>;
  return <Compute owner={owner} customerId={customerId} fileId={fileId} fallback={fallback} />;
}

function Compute({
  owner,
  customerId,
  fileId,
  fallback,
}: {
  owner: string;
  customerId: string;
  fileId: string;
  fallback: ReactNode;
}) {
  const data = useCustomerSubmission(customerId, { quiet: true });
  const { result, decisions } = useUnclaimed(customerId, data, { quiet: true });
  const sub = data.kind === 'ok' && data.fileId === fileId ? data.submission : null;
  const text = useMemo(() => {
    // 결정(해당 없음)을 못 풀면 금액이 부풀어 보인다: 그때는 숫자를 내지 않는다
    if (!sub || !result || !decisions?.value) return null;
    const parts = [`미청구 ${manwon(unclaimedAmount(result))}`];
    const disclosure = judgeDisclosure(sub);
    if (disclosure.kind === 'ok') parts.push(`알릴의무 ${disclosure.items.length}건`);
    return parts.join(' · ');
  }, [sub, result, decisions]);
  useEffect(() => {
    if (text) putSummary(owner, customerId, fileId, text);
  }, [owner, customerId, fileId, text]);
  return <>{text ?? fallback}</>;
}
