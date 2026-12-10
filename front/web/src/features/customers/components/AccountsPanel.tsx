// 고객 계좌(2026-11-28): 은행 이름·별칭만 평문 목록, 계좌번호·예금주는 이 기기에서 암호화·복호화.
// 화면에서는 일반 칸처럼 바로 보인다(2026-12-09 사용자 결정: 재인증 없이 목록을 받자마자 이 기기에서 푼다).
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, Notice, Panel, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { operationError } from '../../../platform/api/operationError';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useDeleteCustomerAccountMutation, useGetFeaturesQuery, useListCustomerAccountsQuery } from '../api';
import { addAccount, readAccount, type AccountPlain } from '../flows';

const EMPTY = { bankName: '', number: '', holderName: '', label: '' };

export function AccountsPanel({ customerId, ownerUserId }: { customerId: string; ownerUserId: string }) {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const features = useGetFeaturesQuery();
  const enabled = features.data?.features.customer_account_storage === true;
  const list = useListCustomerAccountsQuery({ id: customerId }, { skip: !enabled });
  const [remove] = useDeleteCustomerAccountMutation();
  const [opened, setOpened] = useState<Record<string, AccountPlain>>({});
  /** 계좌번호를 풀지 못한 계좌(id → 이유). [다시 시도]로 그 계좌만 다시 연다 */
  const [failed, setFailed] = useState<Record<string, ReactNode>>({});
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  const ready = Boolean(sec?.sessionDeviceId);
  const items = list.data?.items;
  const openOne = (id: string, live: () => boolean = () => true) =>
    dispatch(readAccount(customerId, id)).then(
      (plain) => {
        if (!live()) return;
        setOpened((o) => ({ ...o, [id]: plain }));
        setFailed((x) => {
          const next = { ...x };
          delete next[id];
          return next;
        });
      },
      (e: unknown) => live() && setFailed((x) => ({ ...x, [id]: operationError(e) })),
    );
  useEffect(() => {
    if (!ready || !items) return;
    let live = true;
    for (const a of items) void openOne(a.id, () => live);
    return () => {
      live = false;
    };
    // openOne 은 customerId·dispatch 로만 정해진다
  }, [ready, items, customerId, dispatch]);
  // 화면을 떠나면 평문을 버린다
  useEffect(() => () => setOpened({}), []);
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
      await dispatch(addAccount(customerId, ownerUserId, f!));
      setF(null);
    });
  const canSave = f && f.bankName.trim() && f.number.trim() && f.holderName.trim();

  return (
    // 고객 상세 [기본 정보] 안에 들어간다
    <Panel plain headingLevel={3} title="계좌">
      {!ready ? (
        <Notice tone="warning">
          이 기기의 키를 등록하면 계좌를 저장하고 볼 수 있습니다. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : null}
      {list.data?.items.length ? (
        <ul className={page.list}>
          {list.data.items.map((a) => (
            <li key={a.id}>
              <strong>{a.bankName}</strong>
              {a.label ? ` (${a.label})` : ''}{' '}
              {opened[a.id] ? (
                `${opened[a.id]!.number} · ${opened[a.id]!.holderName}`
              ) : failed[a.id] ? (
                <>
                  <span role="alert" className={page.muted}>
                    계좌번호를 불러오지 못했습니다.
                  </span>{' '}
                  <Button variant="secondary" onClick={() => void openOne(a.id)}>
                    다시 시도
                  </Button>
                </>
              ) : ready ? (
                <span role="status" className={page.muted}>
                  불러오는 중…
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
      ) : ready ? (
        <div className={page.pager}>
          <Button variant="secondary" onClick={() => setF(EMPTY)}>
            계좌 추가
          </Button>
        </div>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
