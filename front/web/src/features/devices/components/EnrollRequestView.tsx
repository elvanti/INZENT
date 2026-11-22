import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Badge, Button, Notice, TextField } from '@bozone/ui';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import {
  activatePendingDevice,
  discardPendingDevice,
  enrollmentStatus,
  enrollPoll,
  linkEnrolledDevice,
  localDeviceStatus,
  requestEnrollment,
  type DevicePlatform,
} from '../flows';
import { describeError } from '../model/describe';
import { ENROLL_CLOSED, ENROLL_STATUS_LABEL } from '../model/labels';
import { Fingerprint } from './Fingerprint';
import styles from './devices.module.css';

interface Waiting {
  deviceId: string;
  enrollmentId: string;
  fingerprint: string;
  expiresAt: string;
  /** 방금 요청해 받은 코드(새로고침 뒤에는 없다). 화면 상태(메모리)에만 둔다 */
  code: string | null;
}
type Phase =
  | { kind: 'checking' }
  /** 상태 확인·연결 실패: 등록 요청 폼을 열지 않는다(검토 M1, fail-closed) */
  | { kind: 'error' }
  | { kind: 'start' }
  | ({ kind: 'waiting' } & Waiting)
  | { kind: 'done' }
  | { kind: 'closed'; message: string };

/** 코드 만료를 단말 시계로 판정할 때의 여유(ms) */
const EXPIRY_GRACE_MS = 2 * 60_000;

const platformOf = (): DevicePlatform =>
  typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches ? 'pwa' : 'browser';
const defaultLabel = () => (navigator.userAgent.includes('Mobile') ? '휴대폰 브라우저' : '데스크톱 브라우저');

/**
 * 새 기기(요청 측, FN-056): 이 기기 키를 만들어 등록을 요청하고 6자리 코드·지문을 보여 준다. 기존 기기가 승인해 활성화되면
 * 대기 키를 사용 중 키로 올려 이 세션에 연결한다. 새 키는 키스토어 대기 행에만 있고 이 브라우저의 사용 중 키는 덮지 않는다.
 * 상태 확인이나 연결이 실패하면 요청 폼 대신 오류와 "다시 확인"만 보인다. 코드는 화면 상태(메모리)에만 있다.
 */
export function EnrollRequestView() {
  const dispatch = useAppDispatch();
  const linked = useAppSelector((s) => selectSession(s).me?.security.sessionDeviceId ?? null);
  const [phase, setPhase] = useState<Phase>({ kind: 'checking' });
  const [label, setLabel] = useState(defaultLabel);
  const [progress, setProgress] = useState<{ status: string; done: number; total: number | null } | null>(null);
  const [error, setError] = useState<ReturnType<typeof describeError> | null>(null);
  const [busy, setBusy] = useState(false);

  // 이 브라우저의 키 확인: 대기 키(승인 대기·승인됨·끝남) → 사용 중 키(서버 active면 연결) → 둘 다 없으면 요청 폼
  const check = useCallback(
    async (alive: () => boolean = () => true) => {
      setPhase({ kind: 'checking' });
      setError(null);
      try {
        const st = await dispatch(localDeviceStatus());
        if (st.pending?.status === 'active') {
          await dispatch(activatePendingDevice(st.pending.deviceId));
          if (alive()) setPhase({ kind: 'done' });
          return;
        }
        if (st.pending?.status === 'pending') {
          if (alive()) setPhase({ kind: 'waiting', ...st.pending, code: null });
          return;
        }
        if (st.pending) await dispatch(discardPendingDevice(st.pending.deviceId, { revokeOnServer: false }));
        if (st.main?.status === 'active') {
          // 이 브라우저에 사용 중 키가 있다: 새로 요청하지 않고 이 세션에 연결한다
          await dispatch(linkEnrolledDevice(st.main.deviceId));
          if (alive()) setPhase({ kind: 'done' });
          return;
        }
        if (alive()) setPhase({ kind: 'start' });
      } catch (e) {
        if (!alive()) return;
        setError(describeError(e));
        setPhase({ kind: 'error' });
      }
    },
    [dispatch],
  );

  useEffect(() => {
    if (linked) return;
    let alive = true;
    void check(() => alive);
    return () => {
      alive = false;
    };
  }, [check, linked]);

  // 승인 대기: 주기적으로 상태를 보고, 활성화되면 대기 키를 올려 연결한다. 끝난 등록은 대기 키를 정리한다
  const waiting = phase.kind === 'waiting' ? phase : null;
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const st = await dispatch(enrollmentStatus(waiting.enrollmentId));
        if (!alive) return;
        setProgress({ status: st.status, done: st.rewrapDone, total: st.rewrapTotal });
        if (ENROLL_CLOSED.has(st.status)) {
          await dispatch(discardPendingDevice(waiting.deviceId, { revokeOnServer: false }));
          if (alive)
            setPhase({ kind: 'closed', message: `등록이 끝나지 못했습니다(${ENROLL_STATUS_LABEL[st.status]}).` });
          return;
        }
        // 코드 대조 전 만료는 서버가 다음 대조 때에야 표시하므로 여기서 대기 기기를 폐기하고 정리한다
        // 단말 시계가 빨라도 막 만든 요청을 스스로 끊지 않도록 2분 여유(T1-3 재검토 R1). 실제 만료 판정은 서버가 한다
        if (st.status === 'pending' && Date.now() > Date.parse(waiting.expiresAt) + EXPIRY_GRACE_MS) {
          await dispatch(discardPendingDevice(waiting.deviceId, { revokeOnServer: true }));
          if (alive) setPhase({ kind: 'closed', message: '코드 사용 시간(10분)이 지났습니다.' });
          return;
        }
        if (st.status === 'done') {
          await dispatch(activatePendingDevice(waiting.deviceId));
          if (alive) setPhase({ kind: 'done' });
          return;
        }
      } catch (e) {
        if (alive) setError(describeError(e));
      }
      if (alive) timer = setTimeout(() => void tick(), enrollPoll.ms);
    };
    void tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [dispatch, waiting]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      const t = await dispatch(requestEnrollment({ label: label.trim(), platform: platformOf() }));
      setPhase({
        kind: 'waiting',
        deviceId: t.deviceId,
        enrollmentId: t.enrollmentId,
        fingerprint: t.fingerprint,
        expiresAt: t.expiresAt,
        code: t.code,
      });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  if (linked && phase.kind !== 'done')
    return (
      <Notice tone="success">
        이 기기는 이미 등록되어 이 세션에 연결되어 있습니다. <Link to="/security/devices">내 기기</Link>
      </Notice>
    );

  return (
    <section className={styles.panel} aria-labelledby="enroll-req-h">
      <h2 id="enroll-req-h" className={styles.subtitle}>
        이 기기 추가 요청
      </h2>
      {phase.kind === 'checking' ? <p className={styles.muted}>확인 중…</p> : null}
      {phase.kind === 'error' ? (
        <>
          <Notice tone="warning">
            이 브라우저의 기기 키 상태를 확인하지 못해 등록을 요청할 수 없습니다. 이미 쓰던 키를 덮어쓰지 않도록, 확인이
            될 때까지 기다립니다.
          </Notice>
          <Button variant="secondary" onClick={() => void check()}>
            다시 확인
          </Button>
        </>
      ) : null}
      {phase.kind === 'start' ? (
        <form className={styles.stack} onSubmit={submit} noValidate>
          <p className={styles.muted}>
            이 기기에서 새 암호 키를 만들고 등록을 요청합니다. 키는 이 기기 밖으로 나가지 않습니다. 요청하면 나오는
            코드를 이미 쓰는 기기에 입력해 승인받으세요.
          </p>
          <TextField label="기기 이름" maxLength={50} value={label} onChange={(e) => setLabel(e.target.value)} />
          <Button type="submit" block loading={busy}>
            등록 요청
          </Button>
        </form>
      ) : null}
      {phase.kind === 'waiting' ? (
        <div className={styles.stack}>
          {phase.code ? (
            <>
              <p className={styles.muted}>
                이미 쓰는 기기에서 [보안 설정 → 내 기기 → 다른 기기 승인]을 열고 이 코드를 입력하세요.
              </p>
              <p className={styles.code} aria-label="등록 코드">
                {phase.code}
              </p>
              <p className={styles.muted}>
                코드는 {new Date(phase.expiresAt).toLocaleTimeString('ko-KR')}까지 쓸 수 있습니다. 다른 사람에게 알려
                주지 마세요.
              </p>
            </>
          ) : (
            <Notice tone="info">
              이 기기는 승인을 기다리고 있습니다. 코드를 다시 볼 수는 없습니다. 코드가 필요하면 새로 요청하세요.
            </Notice>
          )}
          <p className={styles.muted}>승인하는 기기 화면의 지문이 아래와 모두 같은지 확인하세요.</p>
          <Fingerprint value={phase.fingerprint} label="이 기기 지문" />
          {progress ? (
            <p className={styles.muted} role="status">
              <Badge tone="info">{ENROLL_STATUS_LABEL[progress.status] ?? progress.status}</Badge>{' '}
              {progress.status === 'rewrapping' && progress.total !== null
                ? `${progress.done}/${progress.total}`
                : null}
            </p>
          ) : null}
          <Button variant="secondary" onClick={() => setPhase({ kind: 'start' })}>
            새 코드로 다시 요청
          </Button>
        </div>
      ) : null}
      {phase.kind === 'done' ? (
        <Notice role="status" tone="success">
          이 기기가 등록되어 연결되었습니다. 이제 이 기기에서 고객 민감 정보를 열 수 있습니다.{' '}
          <Link to="/security/devices">내 기기</Link>
        </Notice>
      ) : null}
      {phase.kind === 'closed' ? (
        <>
          <Notice role="alert" tone="warning">
            {phase.message} 새 기기에서 다시 요청해 주세요(새 키로 다시 만듭니다).
          </Notice>
          <Button onClick={() => void check()}>다시 요청</Button>
        </>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error.message}
          {error.action === 'key_loss' ? (
            <>
              {' '}
              <Link to="/security/key-loss">키 분실 상태 보기</Link>
            </>
          ) : null}
          {error.code === 'no_active_keys' ? (
            <>
              {' '}
              <Link to="/security">첫 기기는 보안 설정에서 등록합니다</Link>
            </>
          ) : null}
        </Notice>
      ) : null}
    </section>
  );
}
