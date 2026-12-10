import { useState } from 'react';
import { Badge, Button, Notice, Panel, Select, TextField, useToast } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useDistributeCouponsMutation, useGetCouponsQuery } from '../api';

const ROLE: Record<string, string> = { owner: '대표', admin: '관리자', planner: '설계사' };

/**
 * 대표·관리자: 운영자에게 받은 공용분 쿠폰을 구성원에게 나눠 준다(나눠 준 것은 거둬들이지 않는다).
 * 쿠폰 1장 = 고객 인증 링크 1개(내보험다보여 + 심평원), 고객이 조회를 끝내면 그 설계사 몫에서 빠진다.
 */
export function CouponDistributeSection() {
  const toast = useToast();
  const q = useGetCouponsQuery(undefined, { refetchOnMountOrArgChange: true });
  const [distribute, { isLoading: busy }] = useDistributeCouponsMutation();
  const [to, setTo] = useState('');
  const [qty, setQty] = useState('');
  const [error, setError] = useState<string | null>(null);
  const pool = q.data?.pool ?? null;
  const members = q.data?.members ?? [];
  const n = Number(qty);
  const valid = to !== '' && Number.isInteger(n) && n >= 1 && pool !== null && n <= pool;

  const submit = async () => {
    setError(null);
    try {
      await distribute({ body: { userId: to, quantity: n } }).unwrap();
      toast.show({
        tone: 'success',
        title: `${members.find((m) => m.userId === to)?.name ?? ''}에게 ${n}장을 나눠 줬습니다.`,
      });
      setQty('');
    } catch (e) {
      setError(errorOf(e).message);
    }
  };

  return (
    <Panel title="쿠폰 나눠 주기">
      <p className={page.muted}>
        쿠폰 1장으로 고객 인증 링크 1개(가입 보험 + 심평원 진료 조회)를 보냅니다. 고객이 조회를 끝내면 1장이 빠집니다.
      </p>
      {q.isError && !q.data ? (
        <Notice role="alert" tone="danger">
          {errorOf(q.error).message}
        </Notice>
      ) : null}
      {q.data ? (
        <>
          <p>
            나눠 줄 수 있는 쿠폰 <strong>{pool ?? 0}장</strong>
          </p>
          <ul className={page.list} aria-label="구성원 쿠폰">
            {members.map((m) => (
              <li key={m.userId} className={page.spread}>
                <span>
                  <strong>{m.name}</strong> <Badge>{ROLE[m.role] ?? m.role}</Badge>
                </span>
                <span>{m.balance}장</span>
              </li>
            ))}
          </ul>
          {pool ? (
            <>
              <Select
                label="받을 사람"
                options={members.map((m) => ({ value: m.userId, label: m.name }))}
                value={to}
                onValueChange={setTo}
              />
              <TextField
                label="장수"
                inputMode="numeric"
                value={qty}
                onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
              />
              <Button variant="secondary" loading={busy} disabled={!valid} onClick={() => void submit()}>
                나눠 주기
              </Button>
            </>
          ) : (
            <Notice>나눠 줄 쿠폰이 없습니다. 운영자에게 쿠폰을 받으면 여기서 나눠 줄 수 있습니다.</Notice>
          )}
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
