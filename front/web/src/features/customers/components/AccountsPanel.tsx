// 고객 계좌: 은행·계좌번호·예금주 모두 평문 칸(0054, 2026-12-10 사용자 결정).
// 2026-12-11 사용자 요청: [기본 정보]의 전화번호·주소와 같은 목록 줄에 가림 없이 보이고, 바로 복사·수정한다.
// 예전에 기기 키로 암호화해 둔 계좌는 키가 있는 기기에서 이 화면을 열 때 이 기기에서 풀어 평문 칸으로 옮긴다.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Button, Notice, TextField, useToast } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { operationError } from '../../../platform/api/operationError';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import {
  useAddCustomerAccountMutation,
  useDeleteCustomerAccountMutation,
  useGetFeaturesQuery,
  useListCustomerAccountsQuery,
  useUpdateCustomerAccountMutation,
} from '../api';
import { copyText } from '../browser';
import { migrateLegacyAccount } from '../flows';

const EMPTY = { bankName: '', number: '', holderName: '', label: '' };
type Form =
  | (typeof EMPTY & { mode: 'add' })
  | { mode: 'edit'; accountId: string; version: number; bankName: string; number: string; holderName: string };

/**
 * [기본 정보] 계좌. row 는 기본 정보 목록(dl) 안의 한 줄, form(추가·수정 칸과 알림)은 목록 아래에 둔다
 * (목록 줄 안에 입력 칸을 넣으면 dl 격자에 같이 걸린다). 조직이 계좌 저장을 끄면 둘 다 null.
 */
export function useCustomerAccounts(customerId: string): { row: ReactNode; form: ReactNode } {
  const dispatch = useAppDispatch();
  const toast = useToast();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const features = useGetFeaturesQuery();
  const enabled = features.data?.features.customer_account_storage === true;
  const list = useListCustomerAccountsQuery({ id: customerId }, { skip: !enabled });
  const [add] = useAddCustomerAccountMutation();
  const [update] = useUpdateCustomerAccountMutation();
  const [remove] = useDeleteCustomerAccountMutation();
  /** 옮기지 못한 옛 암호화 계좌(id → 이유). [다시 시도]로 그 계좌만 다시 옮긴다 */
  const [failed, setFailed] = useState<Record<string, ReactNode>>({});
  /** 이 화면에서 옮기기를 시작한 계좌(같은 계좌를 두 번 보내지 않는다) */
  const tried = useRef(new Set<string>());
  const [f, setF] = useState<Form | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  // 다른 고객으로 옮기면 열어 둔 입력 칸·오류를 버린다(계좌 id 는 고객마다 달라 tried 는 그대로 둔다)
  const [forId, setForId] = useState(customerId);
  if (forId !== customerId) {
    setForId(customerId);
    setF(null);
    setFailed({});
    setError(null);
  }
  const ready = Boolean(sec?.sessionDeviceId);
  const items = list.currentData?.items;
  const migrateOne = (id: string, version: number) => {
    tried.current.add(id);
    setFailed((x) => {
      const next = { ...x };
      delete next[id];
      return next;
    });
    dispatch(migrateLegacyAccount(customerId, id, version)).catch((e: unknown) =>
      setFailed((x) => ({ ...x, [id]: operationError(e) })),
    );
  };
  useEffect(() => {
    if (!ready || !items) return;
    for (const a of items) if (a.encrypted && !tried.current.has(a.id)) migrateOne(a.id, a.version);
    // migrateOne 은 customerId·dispatch 로만 정해진다
  }, [ready, items]);
  if (!enabled) return { row: null, form: null };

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
      if (!f) return;
      if (f.mode === 'add')
        await add({
          id: customerId,
          body: { bankName: f.bankName, number: f.number, holderName: f.holderName, label: f.label || null },
        }).unwrap();
      else
        await update({
          id: customerId,
          accountId: f.accountId,
          body: { version: f.version, number: f.number, holderName: f.holderName },
        }).unwrap();
      setF(null);
    });
  const canSave = f && (f.mode === 'edit' || f.bankName.trim()) && /\d/.test(f.number) && f.holderName.trim();
  const legacyWaiting = !ready && items?.some((a) => a.encrypted);
  const copy = async (bank: string, number: string) => {
    const ok = await copyText(number);
    toast.show(
      ok
        ? { tone: 'success', title: `${bank} 계좌번호를 복사했습니다.` }
        : { tone: 'danger', title: '복사하지 못했습니다.' },
    );
  };

  const row = (
    <div>
      <dt>계좌</dt>
      <dd>
        {items?.length ? (
          <ul className={page.list} aria-label="계좌 목록">
            {items.map((a) => (
              <li key={a.id}>
                <strong>{a.bankName}</strong>
                {a.label ? ` (${a.label})` : ''}{' '}
                {!a.encrypted ? (
                  <>
                    {`${a.number ?? ''} · ${a.holderName ?? ''}`}{' '}
                    <Button
                      variant="ghost"
                      aria-label={`${a.bankName} 계좌번호 복사`}
                      onClick={() => void copy(a.bankName, a.number ?? '')}
                    >
                      복사
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label={`${a.bankName} 계좌 수정`}
                      disabled={busy}
                      onClick={() =>
                        setF({
                          mode: 'edit',
                          accountId: a.id,
                          version: a.version,
                          bankName: a.bankName,
                          number: a.number ?? '',
                          holderName: a.holderName ?? '',
                        })
                      }
                    >
                      수정
                    </Button>
                  </>
                ) : failed[a.id] ? (
                  <>
                    <span role="alert" className={page.muted}>
                      예전에 암호화해 둔 계좌번호를 옮기지 못했습니다.
                    </span>{' '}
                    <Button variant="secondary" onClick={() => migrateOne(a.id, a.version)}>
                      다시 시도
                    </Button>
                  </>
                ) : ready ? (
                  <span role="status" className={page.muted}>
                    예전 계좌번호를 옮기는 중…
                  </span>
                ) : null}{' '}
                <Button
                  variant="ghost"
                  aria-label={`${a.bankName} 계좌 삭제`}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => void (await remove({ id: customerId, accountId: a.id }).unwrap()))
                  }
                >
                  삭제
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <span className={page.muted}>저장된 계좌가 없습니다.</span>
        )}{' '}
        {f ? null : (
          <Button variant="secondary" onClick={() => setF({ mode: 'add', ...EMPTY })}>
            계좌 추가
          </Button>
        )}
      </dd>
    </div>
  );

  const form = (
    <>
      {legacyWaiting ? (
        <Notice tone="warning">
          예전에 이 기기 키로 암호화해 둔 계좌가 있습니다. 키를 등록한 기기에서 이 화면을 열면 일반 칸으로 옮겨져
          보입니다. <Link to="/security">보안 설정</Link>
        </Notice>
      ) : null}
      {f ? (
        <section aria-label={f.mode === 'add' ? '계좌 추가' : `${f.bankName} 계좌 수정`} className={page.stack}>
          {f.mode === 'add' ? (
            <TextField
              label="은행"
              required
              maxLength={20}
              value={f.bankName}
              onChange={(e) => setF({ ...f, bankName: e.target.value })}
            />
          ) : null}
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
          {f.mode === 'add' ? (
            <TextField
              label="별칭(선택)"
              maxLength={30}
              value={f.label}
              onChange={(e) => setF({ ...f, label: e.target.value })}
            />
          ) : null}
          <div className={page.pager}>
            <Button variant="secondary" onClick={() => setF(null)}>
              취소
            </Button>
            <Button loading={busy} disabled={!canSave} onClick={() => void save()}>
              저장
            </Button>
          </div>
        </section>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </>
  );
  return { row, form };
}
