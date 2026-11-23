import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button, Checkbox, Notice, TextField } from '@bozone/ui';
import { TotpRequiredNotice, useStepUp } from '../../security';
import { FingerprintMismatch, type RewrapProgress } from '../../../platform/keystore/enroll';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import {
  activateEnrollment,
  confirmEnrollment,
  forgetApproval,
  loadEnrollmentForResume,
  revokeDevice,
  rewrapEnrollment,
  skipUnrecoverable,
  verifyEnrollmentCode,
  type VerifiedEnrollment,
} from '../flows';
import { describeError } from '../model/describe';
import { ENROLL_CLOSED, PLATFORM_LABEL } from '../model/labels';
import { Fingerprint } from './Fingerprint';
import styles from './devices.module.css';

interface NewDeviceView {
  id: string;
  fingerprint: string;
  label: string | null;
  platform: string | null;
}
type Phase =
  | { kind: 'code' }
  | { kind: 'loading' }
  /** 지문 대조. confirmed가 false면 첫 확인(confirm), true면 재래핑 재개 전 재대조. proof = 승인 기기 소지 증명 c(메모리에만) */
  | { kind: 'fingerprint'; enrollmentId: string; device: NewDeviceView; proof: string; confirmed: boolean }
  | {
      kind: 'rewrap';
      enrollmentId: string;
      deviceId: string;
      fingerprint: string;
      proof: string;
      resumed: boolean;
    }
  | { kind: 'done'; warnSkipped: boolean }
  /** 더 진행할 수 없음. cancelDeviceId가 있으면 그 대기 기기를 폐기(등록 취소)하라고 안내한다(지문 불일치, 검토 L2) */
  | { kind: 'stopped'; message: string; cancelDeviceId?: string; enrollmentId?: string };

type RunState =
  | { kind: 'running' }
  | { kind: 'paused'; message: string }
  /** 이 기기로 풀 수 없는 DEK(N1). 사람이 확인하면 건너뛰기(D-055) 뒤 다시 돌린다 */
  | { kind: 'incomplete'; ids: string[] }
  /** 다른 기기에 래핑본이 있어 건너뛰지 못한 DEK(D-055 L2). 그 기기의 증인 확인(알림·새 기기로 옮기기, D053-M3a) 뒤 다시 시도. done = 앞서 이미 건너뛴 수(I8) */
  | { kind: 'blocked'; ids: string[]; done: number }
  | { kind: 'failed'; message: string };

/**
 * 승인 기기(FN-056, N29 A): 새 기기 코드 입력(최근 TOTP) → 소지 증명 challenge 열기 → 사람이 두 화면 지문 대조 → 재래핑(페이지 단위,
 * 중단·재개) → 활성화. 지문 확인 전·재래핑 중 새로고침해도 주소(?e=등록 id)나 기기 목록의 링크로 이어 간다(재봉인 GET으로 challenge를
 * 다시 열어 c를 얻는다, T1-4 M2·R3). confirm 때 확인한 새 기기 id·지문을 키스토어에 남겨 재개 때 자동 대조하고(검토 M2), 기록이 없으면
 * (다른 브라우저) 사람이 새 기기 화면을 다시 열어 대조한다. c는 재래핑 조회·제출·활성화에 다시 내며 화면 상태에만 있다.
 * 이 기기로 풀 수 없는 키(N1)는 사람이 "복구할 수 없음, 재입력 대상으로 표시하고 계속"을 확인하면 건너뛰기(D-055) 뒤 활성화까지 이어 간다.
 * challenge·증명·DEK는 store에 없다.
 */
export function EnrollApproveView() {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const ensureStepUp = useStepUp();
  const [params, setParams] = useSearchParams();
  const resumeId = params.get('e');
  const [phase, setPhase] = useState<Phase>(resumeId ? { kind: 'loading' } : { kind: 'code' });
  const [code, setCode] = useState('');
  const [same, setSame] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ReturnType<typeof describeError> | null>(null);
  const [progress, setProgress] = useState<RewrapProgress | null>(null);
  const [run, setRun] = useState<RunState | null>(null);
  const abort = useRef<AbortController | null>(null);
  const recovery = { stepUp: ensureStepUp };
  const ready = Boolean(sec?.totpEnabled && sec.sessionDeviceId);

  const suspiciousStop = (enrollmentId: string, deviceId: string) =>
    setPhase({
      kind: 'stopped',
      message:
        '처음 진행인데 옮겨야 할 키가 이미 모두 옮겨져 있었습니다. 다른 누군가 이 등록을 진행했을 수 있어 활성화하지 않았습니다. 이 등록을 취소하고 비밀번호를 바꾼 뒤, 본인 기기라면 새 기기에서 다시 요청해 주세요.',
      cancelDeviceId: deviceId,
      enrollmentId,
    });
  const mismatchStop = (enrollmentId: string, deviceId: string) =>
    setPhase({
      kind: 'stopped',
      message:
        '새 기기의 키가 확인한 지문과 다릅니다. 키를 옮기지 않고 멈췄습니다. 이 등록을 취소하고, 본인 기기라면 새 기기에서 다시 요청해 주세요.',
      cancelDeviceId: deviceId,
      enrollmentId,
    });
  const fail = (e: unknown, enrollmentId?: string) => {
    const v = describeError(e);
    setError(v);
    // 등록이 끝났다(증명 불일치·잠김·만료): 더 진행할 수 없으니 처음 화면으로
    if (v.action === 'rerequest') {
      if (enrollmentId) void dispatch(forgetApproval(enrollmentId)).catch(() => undefined);
      setPhase({ kind: 'stopped', message: v.message });
    }
  };

  // 주소에 등록 id가 있으면(재래핑 재개): 상태를 보고 재래핑 중이면 지문을 다시 대조한 뒤 이어 간다
  useEffect(() => {
    if (!resumeId || phase.kind !== 'loading' || !ready) return;
    let alive = true;
    dispatch(loadEnrollmentForResume(resumeId, { stepUp: ensureStepUp }))
      .then((st) => {
        if (!alive) return;
        if ((st.status === 'rewrapping' || st.status === 'code_verified') && st.newDevice && st.proof) {
          const nd = st.newDevice;
          if (st.status === 'rewrapping' && st.approved) {
            // 이 브라우저가 confirm 때 확인한 값과 자동 대조: 다르면 이어 가지 않는다
            if (st.approved.newDeviceId !== nd.id || st.approved.fingerprint !== nd.fingerprint)
              return mismatchStop(resumeId, st.approved.newDeviceId);
            setProgress({ done: st.rewrapDone, total: st.rewrapTotal, skipped: 0, unrecoverable: 0 });
            setPhase({
              kind: 'rewrap',
              enrollmentId: resumeId,
              deviceId: st.approved.newDeviceId,
              fingerprint: st.approved.fingerprint,
              proof: st.proof,
              resumed: true,
            });
            return setRun({ kind: 'paused', message: '확인했던 새 기기 지문과 일치합니다.' });
          }
          // 지문 확인 전(code_verified)이면 첫 확인, 재래핑 중인데 기록이 없으면(다른 브라우저) 사람이 다시 대조
          return setPhase({
            kind: 'fingerprint',
            enrollmentId: resumeId,
            device: { id: nd.id, fingerprint: nd.fingerprint, label: nd.label, platform: nd.platform },
            proof: st.proof,
            confirmed: st.status === 'rewrapping',
          });
        }
        if (st.status === 'done') setPhase({ kind: 'done', warnSkipped: false });
        else if (st.status === 'pending') setPhase({ kind: 'code' });
        else
          setPhase({
            kind: 'stopped',
            message: ENROLL_CLOSED.has(st.status)
              ? '이 등록은 끝났습니다(만료·잠김·취소). 새 기기에서 다시 요청해 주세요.'
              : '이어 갈 수 없는 등록입니다.',
          });
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(describeError(e));
        setPhase({ kind: 'stopped', message: '등록 상태를 불러오지 못했습니다.' });
      });
    return () => {
      alive = false;
    };
  }, [dispatch, ensureStepUp, phase.kind, ready, resumeId]);

  // 화면을 떠나면 진행 중인 재래핑을 멈춘다(남은 것은 다음에 이어 간다)
  useEffect(() => () => abort.current?.abort(), []);

  const startRewrap = async (
    enrollmentId: string,
    deviceId: string,
    fingerprint: string,
    proof: string,
    resumed: boolean,
    expectedTotal?: number,
  ) => {
    setPhase({ kind: 'rewrap', enrollmentId, deviceId, fingerprint, proof, resumed });
    setRun({ kind: 'running' });
    setError(null);
    const ac = new AbortController();
    abort.current = ac;
    try {
      const r = await dispatch(
        rewrapEnrollment(
          enrollmentId,
          { deviceId, fingerprint },
          {
            proof,
            resumed,
            expectedTotal,
            recovery,
            onProgress: setProgress,
            signal: ac.signal,
          },
        ),
      );
      if (r.kind === 'paused')
        return setRun({
          kind: 'paused',
          message:
            r.reason === 'mfa'
              ? '본인 확인(2단계 인증)이 필요해 멈췄습니다.'
              : r.reason === 'retry'
                ? '서버가 바빠 멈췄습니다.'
                : '중단했습니다.',
        });
      if (r.kind === 'incomplete') return setRun({ kind: 'incomplete', ids: r.unrecoverable });
      // 처음 진행인데 내가 낸 것이 0(누군가 먼저 채움): 활성화하지 않고 등록 취소를 안내한다(T1-4 S3)
      if (r.kind === 'suspicious') {
        setRun(null);
        return suspiciousStop(enrollmentId, deviceId);
      }
      await dispatch(activateEnrollment(enrollmentId, proof, recovery));
      setRun(null);
      setPhase({ kind: 'done', warnSkipped: r.skippedUnexpected });
    } catch (e) {
      // 지문 불일치는 끝난 상태: "이어서 진행"을 보이지 않고 등록 취소를 안내한다(검토 L2)
      if (e instanceof FingerprintMismatch) {
        setRun(null);
        return mismatchStop(enrollmentId, deviceId);
      }
      const v = describeError(e);
      // 활성화 직전에 새 키가 생겼다: 다시 돌리면 남은 키부터 옮긴다(풀 수 없는 키면 확인 단계로)
      if (v.code === 'rewrap_incomplete') return setRun({ kind: 'paused', message: v.message });
      setRun({ kind: 'failed', message: v.message });
      if (v.action === 'rerequest') {
        void dispatch(forgetApproval(enrollmentId)).catch(() => undefined);
        setPhase({ kind: 'stopped', message: v.message });
      }
    }
  };

  /** N1(D-055): 사람이 확인한 풀 수 없는 키를 '복구 불가' 표식 + 재입력 대상으로 → 남은 것을 다시 돌려 활성화. 다른 기기가 열 수 있으면 멈춘다 */
  const skipAndContinue = async (ids: string[]) => {
    if (phase.kind !== 'rewrap') return;
    const { enrollmentId, deviceId, fingerprint, proof } = phase;
    setRun({ kind: 'running' });
    setError(null);
    try {
      const r = await dispatch(skipUnrecoverable(enrollmentId, ids, proof, recovery));
      if (r.blocked.length > 0) return setRun({ kind: 'blocked', ids: r.blocked, done: r.done });
    } catch (e) {
      const v = describeError(e);
      setRun({ kind: 'failed', message: v.message });
      if (v.action === 'rerequest') {
        void dispatch(forgetApproval(enrollmentId)).catch(() => undefined);
        setPhase({ kind: 'stopped', message: v.message });
      }
      return;
    }
    await startRewrap(enrollmentId, deviceId, fingerprint, proof, true);
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!(await ensureStepUp())) return;
    setBusy(true);
    try {
      const v: VerifiedEnrollment = await dispatch(verifyEnrollmentCode(code.trim(), recovery));
      setCode('');
      setSame(false);
      // 지문 확인 전에 새로고침해도 재봉인 GET으로 이어 가도록 등록 id(비밀 아님)를 주소에 남긴다(T1-3 L4·R3)
      setParams({ e: v.enrollmentId }, { replace: true });
      setPhase({
        kind: 'fingerprint',
        enrollmentId: v.enrollmentId,
        device: {
          id: v.newDevice.id,
          fingerprint: v.newDevice.fingerprint,
          label: v.newDevice.label,
          platform: v.newDevice.platform,
        },
        proof: v.proof,
        confirmed: false,
      });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (phase.kind !== 'fingerprint') return;
    setBusy(true);
    setError(null);
    try {
      let total: number | undefined;
      if (!phase.confirmed) {
        total = (
          await dispatch(
            confirmEnrollment(
              phase.enrollmentId,
              { id: phase.device.id, fingerprint: phase.device.fingerprint },
              phase.proof,
              recovery,
            ),
          )
        ).rewrapTotal;
        // 새로고침해도 이어 가도록 주소에 등록 id(비밀 아님)만 남긴다. 증명은 화면 메모리에만(재개 때는 재봉인으로 다시 연다)
        setParams({ e: phase.enrollmentId }, { replace: true });
      }
      setBusy(false);
      await startRewrap(
        phase.enrollmentId,
        phase.device.id,
        phase.device.fingerprint,
        phase.proof,
        phase.confirmed,
        total,
      );
    } catch (err) {
      setBusy(false);
      fail(err, phase.enrollmentId);
    }
  };

  /** 등록 취소 = 새 기기(pending) 폐기. 지문 단계의 "지문이 다릅니다"와 재래핑 중 지문 불일치 뒤에 쓴다 */
  const cancelEnrollment = async (deviceId: string, enrollmentId: string) => {
    setBusy(true);
    setError(null);
    try {
      await dispatch(revokeDevice(deviceId, 'user_revoked', recovery));
      await dispatch(forgetApproval(enrollmentId));
      setPhase({
        kind: 'stopped',
        message: '등록을 취소했습니다. 본인 기기가 맞다면 새 기기에서 다시 요청해 주세요.',
      });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const reject = () =>
    phase.kind === 'fingerprint' ? cancelEnrollment(phase.device.id, phase.enrollmentId) : undefined;

  if (!sec?.totpEnabled) return <TotpRequiredNotice action="새 기기 승인" />;
  if (!sec.sessionDeviceId)
    return (
      <Notice tone="warning">
        이 세션에 연결된 기기가 없어 승인할 수 없습니다. 이미 등록된 기기에서 승인해 주세요.{' '}
        <Link to="/security">보안 설정</Link>
      </Notice>
    );

  return (
    <section className={styles.panel} aria-labelledby="approve-h">
      <h2 id="approve-h" className={styles.subtitle}>
        다른 기기 승인
      </h2>
      {phase.kind === 'loading' ? <p className={styles.muted}>등록 상태를 확인하는 중…</p> : null}
      {phase.kind === 'code' ? (
        <form className={styles.stack} onSubmit={verify} noValidate>
          <Notice tone="warning">
            코드는 본인이 직접 들고 있는 새 기기 화면에서만 읽어 입력하세요. 전화·메시지로 코드를 불러 주며 입력을
            부탁하면 사기입니다. 승인하면 그 기기가 고객 민감 정보를 열 수 있게 됩니다.
          </Notice>
          <TextField
            label="새 기기의 6자리 코드"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" block loading={busy} disabled={!/^\d{6}$/.test(code.trim())}>
            코드 확인
          </Button>
        </form>
      ) : null}
      {phase.kind === 'fingerprint' ? (
        <div className={styles.stack}>
          <p className={styles.muted}>
            {phase.device.label ?? (phase.device.platform ? PLATFORM_LABEL[phase.device.platform] : null) ?? '새 기기'}
          </p>
          <Notice tone="warning">
            그 새 기기를 지금 본인이 직접 들고 있지 않다면 승인하지 마세요. 누군가 알려 준 코드를 입력했다면 지문이
            같아도 승인하면 안 됩니다. 승인하면 그 기기가 고객 민감 정보를 열 수 있게 됩니다.
          </Notice>
          {phase.confirmed ? (
            <Notice tone="info">
              이 브라우저에 지문 확인 기록이 없어 다시 대조합니다. 새 기기 화면을 지금 다시 열어 지문을 하나씩
              대조하세요.
            </Notice>
          ) : null}
          <p className={styles.muted}>새 기기 화면의 지문과 아래 16묶음이 모두 같은지 하나씩 대조하세요.</p>
          <Fingerprint value={phase.device.fingerprint} label="새 기기 지문" />
          <Checkbox checked={same} onCheckedChange={setSame} label="새 기기 화면의 지문과 모두 같습니다" />
          <div className={styles.actions}>
            <Button loading={busy} disabled={!same} onClick={() => void approve()}>
              {phase.confirmed ? '이어서 키 옮기기' : '승인하고 키 옮기기'}
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => void reject()}>
              지문이 다릅니다 · 등록 취소
            </Button>
          </div>
        </div>
      ) : null}
      {phase.kind === 'rewrap' ? (
        <div className={styles.stack}>
          <p className={styles.muted}>
            이 기기가 가진 암호 키를 새 기기용으로 다시 잠그는 중입니다. 화면을 닫아도 이 브라우저의 [내 기기] 화면에서
            이어 갈 수 있습니다.
          </p>
          <progress
            className={styles.progress}
            aria-label="키 옮기기 진행"
            value={progress?.done ?? 0}
            max={progress?.total ?? undefined}
          />
          <p className={styles.muted} role="status">
            {progress?.total !== null && progress?.total !== undefined
              ? `${progress.done}/${progress.total}`
              : '준비 중'}
          </p>
          {run?.kind === 'running' ? (
            <Button variant="secondary" onClick={() => abort.current?.abort()}>
              중단
            </Button>
          ) : null}
          {run?.kind === 'paused' || run?.kind === 'failed' ? (
            <>
              <Notice role="alert" tone="warning">
                {run.message} 남은 키부터 이어서 옮깁니다.
              </Notice>
              <Button
                onClick={() =>
                  void startRewrap(phase.enrollmentId, phase.deviceId, phase.fingerprint, phase.proof, true)
                }
              >
                이어서 진행
              </Button>
            </>
          ) : null}
          {run?.kind === 'incomplete' ? (
            <>
              <Notice role="alert" tone="warning">
                이 기기로 열 수 없는 암호 키 {run.ids.length}개가 있습니다. 이 항목은 복구할 수 없습니다. 재입력
                대상으로 표시하고 계속하면 새 기기를 활성화하고, 그 키로 저장된 고객 정보는 다시 입력해야 합니다. 이
                등록에서만 복구 불가로 처리됩니다. 그 키를 열 수 있는 다른 기기가 있으면 건너뛰지 않고, 그 기기에서 키를
                새 기기로 옮기도록 안내합니다.
              </Notice>
              <Button onClick={() => void skipAndContinue(run.ids)}>재입력 대상으로 표시하고 계속</Button>
            </>
          ) : null}
          {run?.kind === 'blocked' ? (
            <>
              <Notice role="alert" tone="warning">
                {run.done > 0 ? `앞서 ${run.done}개 항목은 이미 이 등록에서 재입력 대상으로 표시했습니다. ` : ''}
                남은 {run.ids.length}개 키는 다른 기기에도 있어 건너뛰지 않았습니다. 그 기기의 [보안 &gt; 내 기기 &gt;
                열 수 없는 키 확인]에서 확인해 주세요. 그 기기는 열 수 없는 키를 알리고, 열 수 있는 키는 새 기기 지문을
                대조한 뒤 새 기기로 옮깁니다. 그다음 여기서 [다시 시도]를 눌러 주세요.
              </Notice>
              <Notice tone="info">
                그 다른 기기를 더 쓸 수 없을 때(분실·고장)만 <Link to="/security/devices">기기 관리</Link>에서 그
                기기(이 키를 가진 다른 기기, 지금 쓰는 이 기기 아님)를 폐기한 뒤 다시 시도하세요. 폐기는 되돌릴 수 없고,
                그 기기만 열 수 있던 항목은 다시 입력해야 합니다.
              </Notice>
              <div className={styles.actions}>
                <Button onClick={() => void skipAndContinue(run.ids)}>다시 시도</Button>
                <Button
                  variant="danger"
                  loading={busy}
                  onClick={() => void cancelEnrollment(phase.deviceId, phase.enrollmentId)}
                >
                  등록 취소(대기 기기 폐기)
                </Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}
      {phase.kind === 'done' ? (
        <>
          <Notice role="status" tone="success">
            새 기기를 승인했습니다. 새 기기 화면이 곧 자동으로 연결됩니다. <Link to="/security/devices">내 기기</Link>
          </Notice>
          {phase.warnSkipped ? (
            <Notice tone="warning">
              처음 진행인데 이미 옮겨진 키가 있었습니다. 본인이 다른 곳에서 승인한 적이 없다면 새 기기를 폐기하고 다시
              요청하세요.
            </Notice>
          ) : null}
        </>
      ) : null}
      {phase.kind === 'stopped' ? (
        <>
          <Notice role="alert" tone="warning">
            {phase.message}
          </Notice>
          {phase.cancelDeviceId && phase.enrollmentId ? (
            <Button
              variant="danger"
              loading={busy}
              onClick={() => void cancelEnrollment(phase.cancelDeviceId!, phase.enrollmentId!)}
            >
              등록 취소(대기 기기 폐기)
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onClick={() => {
              setParams({}, { replace: true });
              setError(null);
              setPhase({ kind: 'code' });
            }}
          >
            새 코드 입력
          </Button>
        </>
      ) : null}
      {error && phase.kind !== 'stopped' ? (
        <Notice role="alert" tone="danger">
          {error.message}
          {error.action === 'key_loss' ? (
            <>
              {' '}
              <Link to="/security/key-loss">키 분실 상태 보기</Link>
            </>
          ) : null}
        </Notice>
      ) : null}
    </section>
  );
}
