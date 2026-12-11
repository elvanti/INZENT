// 고객 계좌: 은행·계좌번호·예금주 모두 평문 칸(0054, 2026-12-10 사용자 결정). 목록을 받자마자 일반 칸처럼 보인다.
// 예전에 기기 키로 암호화해 둔 계좌는 키가 있는 기기에서 이 화면을 열 때 이 기기에서 풀어 평문 칸으로 옮긴다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, Notice, Panel, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { operationError } from '../../../platform/api/operationError';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import {
  useAddCustomerAccountMutation,
  useDeleteCustomerAccountMutation,
  useGetFeaturesQuery,
  useListCustomerAccountsQuery,
} from '../api';
import { migrateLegacyAccount } from '../flows';

const EMPTY = { bankName: '', number: '', holderName: '', label: '' };

export function AccountsPanel({ customerId }: { customerId: string }) {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const features = useGetFeaturesQuery();
  const enabled = features.data?.features.customer_account_storage === true;
  const list = useListCustomerAccountsQuery({ id: customerId }, { skip: !enabled });
  const [add] = useAddCustomerAccountMutation();
  const [remove] = useDeleteCustomerAccountMutation();
  /** 옮기지 못한 옛 암호화 계좌(id → 이유). [다시 시도]로 그 계좌만 다시 옮긴다 */
  const [failed, setFailed] = useState<Record<string, ReactNode>>({});
  /** 이 화면에서 옮기기를 시작한 계좌(같은 계좌를 두 번 보내지 않는다) */
  const tried = useRef(new Set<string>());
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const ready = Boolean(sec?.sessionDeviceId);
  const items = list.data?.items;
  const migrateOne = (id: string) => {
    tried.current.add(id);
    setFailed((x) => {
      const next = { ...x };
      delete next[id];
      return next;
    });
    dispatch(migrateLegacyAccount(customerId, id)).catch((e: unknown) =>
      setFailed((x) => ({ ...x, [id]: operationError(e) })),
    );
  };
  useEffect(() => {
    if (!ready || !items) return;
    for (const a of items) if (a.encrypted && !tried.current.has(a.id)) migrateOne(a.id);
    // migrateOne 은 customerId·dispatch 로만 정해진다
  }, [ready, items]);
  if (!enabled) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(operationError(e));
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      await add({
        id: customerId,
        body: { bankName: f!.bankName, number: f!.number, holderName: f!.holderName, label: f!.label || null },
      }).unwrap();
      setF(null);
    });
  const canSave = f && f.bankName.trim() && /\d/.test(f.number) && f.holderName.trim();
  const legacyWaiting = !ready && items?.some((a) => a.encrypted);

  return (
    // 고객 상세 [기본 정보] 안에 들어간다
    <Panel plain headingLevel={3} title="계좌">
      {legacyWaiting ? (
        <Notice tone="warning">
          예전에 이 기기 키로 암호화해 둔 계좌가 있습니다. 키를 등록한 기기에서 이 화면을 열면 일반 칸으로 옮겨져
          보입니다. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : null}
      {items?.length ? (
        <ul className={page.list}>
          {items.map((a) => (
            <li key={a.id}>
              <strong>{a.bankName}</strong>
              {a.label ? ` (${a.label})` : ''}{' '}
              {!a.encrypted ? (
                `${a.number ?? ''} · ${a.holderName ?? ''}`
              ) : failed[a.id] ? (
                <>
                  <span role="alert" className={page.muted}>
                    예전에 암호화해 둔 계좌번호를 옮기지 못했습니다.
                  </span>{' '}
                  <Button variant="secondary" onClick={() => migrateOne(a.id)}>
                    다시 시도
                  </Button>
                </>
              ) : ready ? (
                <span role="status" className={page.muted}>
                  예전 계좌번호를 옮기는 중…
                </span>
              ) : null}{' '}
              <Button
                variant="secondary"
                onClick={() => void run(async () => void (await remove({ id: customerId, accountId: a.id }).unwrap()))}
              >
                삭제
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className={page.muted}>저장된 계좌가 없습니다.</p>
      )}
      {f ? (
        <>
          <TextField
            label="은행"
            required
            maxLength={20}
            value={f.bankName}
            onChange={(e) => setF({ ...f, bankName: e.target.value })}
          />
          <TextField
            label="계좌번호"
            required
            inputMode="numeric"
            maxLength={30}
            value={f.number}
            onChange={(e) => setF({ ...f, number: e.target.value.replace(/[^\d-]/g, '') })}
          />
          <TextField
            label="예금주"
            required
            maxLength={30}
            value={f.holderName}
            onChange={(e) => setF({ ...f, holderName: e.target.value })}
          />
          <TextField
            label="별칭(선택)"
            maxLength={30}
            value={f.label}
            onChange={(e) => setF({ ...f, label: e.target.value })}
          />
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setF(null)}>
              취소
            </Button>
            <Button loading={busy} disabled={!canSave} onClick={() => void save()}>
              저장
            </Button>
          </div>
        </>
      ) : (
        <div className={page.pager}>
          <Button variant="secondary" onClick={() => setF(EMPTY)}>
            계좌 추가
          </Button>
        </div>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
