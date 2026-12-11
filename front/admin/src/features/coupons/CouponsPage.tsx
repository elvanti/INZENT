// 고객 인증 링크 쿠폰 지급(2026-12-10). 쿠폰 1장 = 고객 인증 링크 1개(내보험다보여 + 심평원 조회), 고객이 조회를 끝내면 빠진다.
// 이메일로 사람을 찾아 그 사람 몫(개인 사용자·구성원) 또는 그 테넌트 공용분(지점장이 팀원에게 나눠 준다)에 넣는다.
// 결제·유효기간 없음. 개인 구매(결제)는 아직 없다.
import { Button, PageHeader, Panel, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../platform/api';
import { findAccounts, grantCoupons, type CouponAccount } from './api';
import styles from './coupons.module.css';

const ROLE: Record<string, string> = { owner: '대표', admin: '관리자', planner: '설계사', assistant: '보조' };
const canHold = (role: string) => role !== 'assistant';

export function CouponsPage() {
  const [email, setEmail] = useState('');
  const [items, setItems] = useState<CouponAccount[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  const search = (e: FormEvent) => {
    e.preventDefault();
    setDone(null);
    void run(async () => setItems(await findAccounts(email.trim())));
  };
  const grant = (a: CouponAccount, pool: boolean, quantity: number, memo: string) =>
    run(async () => {
      await grantCoupons({ tenantId: a.tenantId, userId: pool ? null : a.userId, quantity, ...(memo ? { memo } : {}) });
      setDone(`${a.tenantName} ${pool ? '공용분' : a.userName}에 ${quantity}장을 넣었습니다.`);
      setItems(await findAccounts(email.trim()));
    });

  return (
    <div className={page.stack}>
      <PageHeader
        title="쿠폰 지급"
        description="쿠폰 1장으로 고객 인증 링크 1개(가입 보험 + 심평원 조회)를 보냅니다. 고객이 조회를 끝내면 1장이 빠집니다. 유효기간은 없습니다."
      />
      <Panel title="사람 찾기">
        <form className={styles.search} onSubmit={search}>
          <TextField label="이메일" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button type="submit" loading={busy} disabled={email.trim().length < 3}>
            찾기
          </Button>
        </form>
      </Panel>
      {error ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
      {done ? <p role="status">{done}</p> : null}
      {items?.length === 0 ? <p>그 이메일로 가입한 활성 사용자가 없습니다.</p> : null}
      {items?.map((a) => (
        <AccountPanel key={a.tenantId} account={a} busy={busy} onGrant={grant} />
      ))}
    </div>
  );
}

function AccountPanel({
  account: a,
  busy,
  onGrant,
}: {
  account: CouponAccount;
  busy: boolean;
  onGrant: (a: CouponAccount, pool: boolean, quantity: number, memo: string) => Promise<void>;
}) {
  const [qty, setQty] = useState('');
  const [memo, setMemo] = useState('');
  const n = Number(qty);
  const ok = Number.isInteger(n) && n >= 1 && n <= 10000;
  const manager = a.role === 'owner' || a.role === 'admin';
  const give = (pool: boolean) => void onGrant(a, pool, n, memo.trim()).then(() => setQty(''));
  return (
    <Panel title={a.tenantName}>
      <dl className={styles.facts}>
        <dt>사람</dt>
        <dd>
          {a.userName} · {ROLE[a.role] ?? a.role}
        </dd>
        <dt>이 사람 몫</dt>
        <dd>{a.userBalance}장</dd>
        <dt>공용분</dt>
        <dd>{a.poolBalance}장 (대표·관리자가 구성원에게 나눠 줍니다)</dd>
      </dl>
      <div className={styles.grant}>
        <TextField
          label={`${a.tenantName} 장수`}
          inputMode="numeric"
          value={qty}
          onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
        />
        <TextField
          label={`${a.tenantName} 메모`}
          value={memo}
          maxLength={200}
          onChange={(e) => setMemo(e.target.value)}
        />
        {canHold(a.role) ? (
          <Button variant="secondary" loading={busy} disabled={!ok} onClick={() => give(false)}>
            {a.userName}에게 주기
          </Button>
        ) : null}
        {manager ? (
          <Button loading={busy} disabled={!ok} onClick={() => give(true)}>
            공용분에 넣기
          </Button>
        ) : null}
      </div>
    </Panel>
  );
}
