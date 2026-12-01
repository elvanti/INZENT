// 고객 계좌(2026-11-28): 은행 이름·별칭만 평문 목록, 계좌번호·예금주는 이 기기에서 암호화·복호화
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Badge, Button, MaskedText, Notice, TextField } from '@bozone/ui';
import { operationError } from '../../../platform/api/operationError';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useStepUp } from '../../security';
import { useDeleteCustomerAccountMutation, useGetFeaturesQuery, useListCustomerAccountsQuery } from '../api';
import { addAccount, readAccount, type AccountPlain } from '../flows';
import styles from './customers.module.css';

const EMPTY = { bankName: '', number: '', holderName: '', label: '' };

export function AccountsPanel({ customerId, ownerUserId }: { customerId: string; ownerUserId: string }) {
  const ensureStepUp = useStepUp();
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const features = useGetFeaturesQuery();
  const enabled = features.data?.features.customer_account_storage === true;
  const list = useListCustomerAccountsQuery({ id: customerId }, { skip: !enabled });
  const [remove] = useDeleteCustomerAccountMutation();
  const [opened, setOpened] = useState<Record<string, AccountPlain>>({});
  const [f, setF] = useState<typeof EMPTY | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // 화면을 떠나면 평문을 버린다
  useEffect(() => () => setOpened({}), []);
  if (!enabled) return null;
  const ready = Boolean(sec?.totpEnabled && sec.sessionDeviceId);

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
  const view = (id: string) =>
    run(async () => {
      if (!(await ensureStepUp())) return;
      const plain = await dispatch(readAccount(customerId, id));
      setOpened((o) => ({ ...o, [id]: plain }));
    });
  const save = () =>
    run(async () => {
      await dispatch(addAccount(customerId, ownerUserId, f!));
      setF(null);
    });
  const canSave = f && f.bankName.trim() && f.number.trim() && f.holderName.trim();

  return (
    <section className={styles.panel} aria-labelledby="acc-h">
      <div className={styles.panelHead}>
        <h2 id="acc-h" className={styles.subtitle}>
          계좌 (암호화)
        </h2>
        <Badge tone="info">이 기기에서만 열림</Badge>
      </div>
      {!ready ? (
        <Notice tone="warning">
          계좌를 저장·열람하려면 2단계 인증과 이 기기의 암호 키 등록이 필요합니다. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : null}
      {list.data?.items.length ? (
        <ul className={styles.list}>
          {list.data.items.map((a) => (
            <li key={a.id}>
              <strong>{a.bankName}</strong>
              {a.label ? ` (${a.label})` : ''}{' '}
              {opened[a.id] ? (
                <MaskedText>{`${opened[a.id]!.number} · ${opened[a.id]!.holderName}`}</MaskedText>
              ) : ready ? (
                <Button variant="secondary" loading={busy} onClick={() => void view(a.id)}>
                  보기
                </Button>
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
        <p className={styles.muted}>저장된 계좌가 없습니다.</p>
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
          <div className={styles.pager}>
            <Button variant="secondary" onClick={() => setF(null)}>
              취소
            </Button>
            <Button loading={busy} disabled={!canSave} onClick={() => void save()}>
              암호화해 저장
            </Button>
          </div>
        </>
      ) : ready ? (
        <div className={styles.pager}>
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
    </section>
  );
}
