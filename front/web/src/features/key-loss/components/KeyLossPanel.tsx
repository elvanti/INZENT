import { useState } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Notice } from '@bozone/ui';
import { TotpRequiredNotice, useStepUp } from '../../security';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { useGetKeyLossStatusQuery } from '../api';
import { cancelKeyLoss, requestKeyLoss } from '../flows';
import { fmtTime, keyLossError, LOSS_PENDING_BLOCKS } from '../model/messages';
import styles from './key-loss.module.css';

const STATUS: Record<string, { label: string; tone: 'neutral' | 'success' | 'warning' | 'danger' }> = {
  none: { label: '키 없음', tone: 'neutral' },
  active: { label: '정상', tone: 'success' },
  loss_pending: { label: '분실 선언 유예 중', tone: 'warning' },
  shredding: { label: '파기 진행 중', tone: 'danger' },
  shredded: { label: '파기됨', tone: 'danger' },
};

/**
 * 키 분실(덮어쓰기, FN-057·N31 (a) B): 상태, 선언 요청(최근 TOTP → 메일 링크), 유예 중 취소(최근 TOTP), 파기 뒤 재시작 안내.
 * 서버는 개인키를 가진 적이 없어 키를 되살릴 수 없다. 선언하면 24시간 뒤 잃은 키와 그 키로만 열 수 있던 값이 파기된다.
 */
export function KeyLossPanel() {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const ensureStepUp = useStepUp();
  const status = useGetKeyLossStatusQuery();
  const [sent, setSent] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const s = status.data;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await fn();
    } catch (e) {
      setError(keyLossError(e));
    } finally {
      setBusy(false);
    }
  };
  const request = () =>
    run(async () => {
      if (!(await ensureStepUp())) return;
      const r = await dispatch(requestKeyLoss({ stepUp: ensureStepUp }));
      setSent(r.expiresAt);
    });
  const cancel = () =>
    run(async () => {
      if (!(await ensureStepUp())) return;
      await dispatch(cancelKeyLoss({ stepUp: ensureStepUp }));
      setDone('분실 선언을 취소했습니다. 키와 데이터는 그대로입니다.');
    });

  return (
    <section className={styles.panel} aria-labelledby="key-loss-h">
      <div className={styles.panelHead}>
        <h2 id="key-loss-h" className={styles.subtitle}>
          키 분실 선언
        </h2>
        {s ? <Badge tone={STATUS[s.status]?.tone ?? 'neutral'}>{STATUS[s.status]?.label ?? s.status}</Badge> : null}
      </div>
      {status.isLoading ? <p className={styles.muted}>불러오는 중…</p> : null}
      {status.isError ? (
        <Notice role="alert" tone="danger">
          {keyLossError(status.error).message}
        </Notice>
      ) : null}

      {s?.status === 'none' ? (
        <p className={styles.muted}>
          아직 이 계정에 암호 키가 없습니다. <Link to="/security">보안 설정</Link>에서 이 기기를 등록하세요.
        </p>
      ) : null}

      {s?.status === 'active' ? (
        <>
          <p className={styles.muted}>
            등록한 기기를 모두 잃어 고객 민감 정보를 열 수 없을 때만 쓰세요. 남은 기기가 하나라도 있으면 그 기기에서 새
            기기를 승인하면 됩니다(<Link to="/security/devices">내 기기</Link>).
          </p>
          <ul className={styles.muted}>
            <li>요청하면 분실 선언 링크를 메일로 보냅니다(30분, 한 번). 링크를 눌러야 선언됩니다.</li>
            <li>
              선언 뒤 24시간 동안은 취소할 수 있고, 그 뒤 잃은 키와 그 키로만 열 수 있던 값(주민번호·진료 메모·서명
              등)이 파기됩니다.
            </li>
            <li>파기 뒤에는 새 기기로 다시 시작하고, 필요한 값은 청구를 작성할 때 다시 입력합니다.</li>
          </ul>
          {!sec?.totpEnabled ? (
            <TotpRequiredNotice action="분실 선언" />
          ) : (
            <Button variant="danger" loading={busy} onClick={() => void request()}>
              분실 선언 메일 받기
            </Button>
          )}
          {sent ? (
            <Notice role="status" tone="info">
              분실 선언 링크를 메일로 보냈습니다. {fmtTime(sent)}까지 한 번 쓸 수 있습니다. 메일이 오지 않으면 스팸함을
              확인한 뒤 다시 요청해 주세요(1시간에 5번까지).
            </Notice>
          ) : null}
        </>
      ) : null}

      {s?.status === 'loss_pending' ? (
        <>
          <Notice tone="warning">
            {fmtTime(s.declaredAt)}에 분실이 선언되었습니다. {fmtTime(s.cooldownUntil)}까지 취소할 수 있고, 그 뒤 키가
            파기됩니다. {LOSS_PENDING_BLOCKS}
          </Notice>
          <p className={styles.muted}>
            선언할 때 잃은 기기에 연결된 로그인은 모두 끊겼습니다. 이 화면에서 취소가 되지 않으면 다시 로그인(2단계
            인증)한 뒤 취소하거나, 선언 때 받은 메일의 취소 링크를 쓰세요.
          </p>
          {!sec?.totpEnabled ? (
            <TotpRequiredNotice action="분실 선언 취소" />
          ) : (
            <Button loading={busy} onClick={() => void cancel()}>
              분실 선언 취소
            </Button>
          )}
        </>
      ) : null}

      {s?.status === 'shredding' ? (
        <Notice tone="warning">
          잃은 키를 파기하는 중입니다. 끝나면 보안 설정에서 이 기기를 새 키로 등록해 다시 시작할 수 있습니다.
        </Notice>
      ) : null}

      {s?.status === 'shredded' ? (
        <Notice tone="info">
          {fmtTime(s.shreddedAt)}에 이전 키를 파기했습니다. <Link to="/security">보안 설정</Link>에서 이 기기를 새 키로
          등록해 다시 시작하세요(2단계 인증 필요). 잃은 값은 고객·청구에 &lsquo;재입력 필요&rsquo;로 표시되고, 진행
          중이던 청구는 다시 서명을 받아야 합니다.
        </Notice>
      ) : null}

      {done ? (
        <Notice role="status" tone="success">
          {done}
        </Notice>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error.message}
        </Notice>
      ) : null}
    </section>
  );
}
