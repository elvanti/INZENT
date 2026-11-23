import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Dialog, Notice, RadioGroup } from '@bozone/ui';
import { TotpRequiredNotice, useStepUp } from '../../security';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useListDevicesQuery } from '../api';
import { myApprovals, revokeDevice } from '../flows';
import type { ApprovalRecord } from '../../../platform/keystore';
import { describeError } from '../model/describe';
import { DEVICE_STATUS_LABEL, PLATFORM_LABEL } from '../model/labels';
import styles from './devices.module.css';

type Reason = 'user_revoked' | 'lost' | 'storage_cleared';
const REASONS: { value: Reason; label: string }[] = [
  { value: 'lost', label: '잃어버렸거나 도난당했습니다' },
  { value: 'storage_cleared', label: '브라우저 데이터를 지웠습니다' },
  { value: 'user_revoked', label: '더 이상 쓰지 않습니다' },
];

/** 내 기기 목록(사용 중·승인 대기)과 폐기, 기기 추가 입구(요청·승인). 활성 상한 3대(N29) */
export function DevicesPanel() {
  const me = useAppSelector((s) => selectSession(s).me);
  const list = useListDevicesQuery();
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const [target, setTarget] = useState<{ id: string; name: string; active: boolean } | null>(null);
  const [reason, setReason] = useState<Reason>('lost');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof describeError> | null>(null);
  // 이 브라우저에서 지문을 확인하고 아직 끝나지 않은 승인(재로그인 뒤에도 이어 가기, 검토 L4)
  const [approvals, setApprovals] = useState<ApprovalRecord[]>([]);
  useEffect(() => {
    let alive = true;
    dispatch(myApprovals())
      .then((a) => alive && setApprovals(a))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [dispatch]);
  const here = me?.security.sessionDeviceId ?? null;
  const items = (list.data?.items ?? []).filter((d) => d.status !== 'revoked');
  const activeCount = items.filter((d) => d.status === 'active').length;

  const revoke = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await dispatch(
        revokeDevice(
          target.id,
          target.active ? reason : 'user_revoked',
          { stepUp: ensureStepUp },
          { active: target.active },
        ),
      );
      setTarget(null);
    } catch (e) {
      setError(describeError(e));
      setTarget(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={styles.stack}>
      <section className={styles.panel} aria-labelledby="devices-h">
        <div className={styles.panelHead}>
          <h2 id="devices-h" className={styles.subtitle}>
            내 기기
          </h2>
          <Badge tone="neutral">사용 중 {activeCount}/3</Badge>
        </div>
        <p className={styles.muted}>
          고객 민감 정보는 여기 있는 사용 중 기기에서만 열 수 있습니다. 잃어버린 기기는 바로 폐기하세요.
        </p>
        {list.isLoading ? <p className={styles.muted}>불러오는 중…</p> : null}
        {list.isError ? (
          <Notice role="alert" tone="danger">
            {describeError(list.error).message}
          </Notice>
        ) : null}
        <ul className={styles.list} aria-label="기기 목록">
          {items.map((d) => {
            const name = d.label ?? PLATFORM_LABEL[d.platform] ?? d.platform;
            // active 기기 폐기는 이 세션 기기(남는 기기)의 소지 증명이 필요하다(T1-4 H1): '이 기기'·기기 없는 세션은 폐기할 수 없다
            const active = d.status === 'active';
            const blocked = active ? (d.id === here ? 'self' : here === null ? 'nodev' : null) : null;
            return (
              <li key={d.id} className={styles.item}>
                <div className={styles.itemMain}>
                  <strong>{name}</strong>
                  <span className={styles.muted}>
                    {PLATFORM_LABEL[d.platform] ?? d.platform} · 등록 {d.createdAt.slice(0, 10)}
                  </span>
                  <div className={styles.badges}>
                    <Badge tone={d.status === 'active' ? 'success' : 'warning'}>
                      {DEVICE_STATUS_LABEL[d.status] ?? d.status}
                    </Badge>
                    {d.id === here ? <Badge tone="info">이 기기</Badge> : null}
                  </div>
                </div>
                <div className={styles.itemAction}>
                  <Button
                    variant="secondary"
                    disabled={blocked !== null}
                    onClick={() => setTarget({ id: d.id, name, active })}
                    aria-label={`${name} ${d.status === 'pending' ? '등록 취소' : '폐기'}`}
                  >
                    {d.status === 'pending' ? '등록 취소' : '폐기'}
                  </Button>
                  {blocked === 'self' ? (
                    <span className={styles.muted}>
                      이 기기는 다른 기기에서 폐기하세요. 쓸 수 있는 기기가 없다면{' '}
                      <Link to="/security/key-loss">분실 선언</Link>
                    </span>
                  ) : null}
                  {blocked === 'nodev' ? (
                    <span className={styles.muted}>기기가 연결된 세션에서만 폐기할 수 있습니다.</span>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
        {error ? (
          <Notice role="alert" tone="danger">
            {error.message}
            {error.action === 'key_loss' ? (
              <>
                {' '}
                <Link to="/security/key-loss">분실 선언 화면으로</Link>
              </>
            ) : null}
          </Notice>
        ) : null}
        {error?.action === 'totp' && !me?.security.totpEnabled ? <TotpRequiredNotice action="기기 폐기" /> : null}
      </section>

      <section className={styles.panel} aria-labelledby="add-h">
        <h2 id="add-h" className={styles.subtitle}>
          기기 추가
        </h2>
        <p className={styles.muted}>
          새 기기에서 추가를 요청하면 6자리 코드와 지문이 나옵니다. 이미 쓰는 기기에서 그 코드를 입력하고 두 화면의
          지문이 같은지 확인해 승인합니다.
        </p>
        {approvals.length > 0 ? (
          <Notice tone="info">
            진행 중인 승인이 있습니다.{' '}
            {approvals.map((a) => (
              <Link key={a.enrollmentId} to={`/security/devices/approve?e=${a.enrollmentId}`}>
                진행 중인 승인 이어 가기
              </Link>
            ))}
          </Notice>
        ) : null}
        <div className={styles.actions}>
          <Link to="/security/devices/add">이 기기 추가 요청(새 기기)</Link>
          <Link to="/security/devices/approve">다른 기기 승인(이미 쓰는 기기)</Link>
          <Link to="/security/devices/witness">열 수 없는 키 확인(다른 기기가 승인 중일 때)</Link>
        </div>
      </section>

      <Dialog
        open={target !== null}
        onOpenChange={(o) => (o ? undefined : setTarget(null))}
        title={target?.active ? '기기 폐기' : '등록 취소'}
        description={
          target?.active
            ? '폐기한 기기로는 더 이상 고객 민감 정보를 열 수 없습니다. 되돌릴 수 없습니다. 지금 쓰는 이 기기의 키로 확인하며, 폐기 뒤에는 남은 기기로만 열 수 있습니다.'
            : '승인 대기 중인 등록을 취소합니다.'
        }
      >
        <div className={styles.stack}>
          <p className={styles.muted}>{target?.name}</p>
          {target?.active ? (
            <RadioGroup
              legend="폐기 이유"
              value={reason}
              onValueChange={(v) => setReason(v as Reason)}
              options={REASONS}
            />
          ) : null}
          <Button variant="danger" block loading={busy} onClick={() => void revoke()}>
            {target?.active ? '폐기' : '등록 취소'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
