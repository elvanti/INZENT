import { useState } from 'react';
import { Button, Notice, Panel, RadioGroup, TextField, useToast } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useLazyGetCouponDevTargetsQuery, useSendCouponsAsDeveloperMutation } from '../api';

const ROLE: Record<string, string> = { owner: '대표', admin: '관리자', team_lead: '팀장', planner: '설계사' };

/**
 * 개발자 계정 전용(0072, 개발·스테이징): 이메일로 계정을 찾아 그 사람이 속한 곳의 몫에 쿠폰을 보낸다.
 * 서버가 devSend 를 알려 줄 때만 보인다(운영·개발자 아닌 계정은 서버도 404).
 */
export function CouponDevSendSection() {
  const toast = useToast();
  const [find, found] = useLazyGetCouponDevTargetsQuery();
  const [send, sending] = useSendCouponsAsDeveloperMutation();
  const [email, setEmail] = useState('');
  const [target, setTarget] = useState('');
  const [qty, setQty] = useState('');
  const [error, setError] = useState<string | null>(null);
  const items = found.data?.items ?? [];
  const chosen = items.find((x) => `${x.tenantId}/${x.userId}` === target);
  const n = Number(qty);
  const valid = Boolean(chosen) && Number.isInteger(n) && n >= 1 && n <= 10000;

  const search = async () => {
    setError(null);
    setTarget('');
    try {
      const r = await find({ email: email.trim() }).unwrap();
      const first = r.items[0];
      if (first) setTarget(`${first.tenantId}/${first.userId}`);
    } catch (e) {
      setError(errorOf(e).message);
    }
  };

  const submit = async () => {
    if (!chosen) return;
    setError(null);
    try {
      const r = await send({ body: { tenantId: chosen.tenantId, userId: chosen.userId, quantity: n } }).unwrap();
      toast.show({ tone: 'success', title: `${chosen.userName}에게 ${n}장을 보냈습니다. 지금 ${r.balance}장입니다.` });
      setQty('');
      void find({ email: email.trim() });
    } catch (e) {
      setError(errorOf(e).message);
    }
  };

  return (
    <Panel title="쿠폰 보내기(개발자)">
      <p className={page.muted}>개발·스테이징 전용입니다. 이메일로 계정을 찾아 그 사람 몫에 쿠폰을 넣습니다.</p>
      <TextField label="받을 계정 이메일" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <Button
        variant="secondary"
        loading={found.isFetching}
        disabled={!email.includes('@')}
        onClick={() => void search()}
      >
        찾기
      </Button>
      {found.data && !items.length ? <p className={page.muted}>쿠폰을 받을 수 있는 계정이 없습니다.</p> : null}
      {items.length ? (
        <>
          <RadioGroup
            legend="받을 곳"
            value={target}
            onValueChange={setTarget}
            options={items.map((x) => ({
              value: `${x.tenantId}/${x.userId}`,
              label: `${x.userName} · ${x.tenantName}(${x.tenantKind === 'org' ? '조직' : '혼자'}) · ${ROLE[x.role] ?? x.role} · 지금 ${x.balance}장`,
            }))}
          />
          <TextField
            label="장수"
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
          />
          <Button loading={sending.isLoading} disabled={!valid} onClick={() => void submit()}>
            보내기
          </Button>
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
