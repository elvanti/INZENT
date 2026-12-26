import { Badge } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { useCustomerConsentsQuery } from '../api';

/** 고객 동의 5종 상태(기본 정보 한 줄). 동의는 고객이 미청구 조회 링크에서 한다 — 여기서는 보기만 */
export function ConsentState({
  customerId,
  compact = false,
}: {
  customerId: string;
  /** 배지만(고객 상세 머리) */ compact?: boolean;
}) {
  const st = useCustomerConsentsQuery({ id: customerId });
  if (!st.data) return compact ? null : <>{st.isError ? '불러오지 못함' : '—'}</>;
  if (compact)
    return <Badge tone={st.data.ready ? 'brand-subtle' : 'neutral'}>{st.data.ready ? '동의 완료' : '동의 전'}</Badge>;
  return st.data.ready ? (
    <Badge tone="success">동의 완료</Badge>
  ) : (
    <>
      <Badge tone="neutral">동의 전</Badge>{' '}
      <span className={page.muted}>미청구 조회 링크를 보내면 고객이 링크에서 동의합니다.</span>
    </>
  );
}
