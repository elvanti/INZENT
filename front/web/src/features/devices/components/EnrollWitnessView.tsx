import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Checkbox, Notice } from '@bozone/ui';
import { TotpRequiredNotice, useStepUp } from '../../security';
import { FingerprintMismatch } from '../../../platform/keystore/enroll';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { loadWitness, moveOpenableKeys, reportUnopenable, type WitnessCheck } from '../flows';
import { describeError } from '../model/describe';
import { PLATFORM_LABEL } from '../model/labels';
import { Fingerprint } from './Fingerprint';
import styles from './devices.module.css';

type State =
  | { kind: 'idle' }
  | { kind: 'none' }
  /** reported = 알린 수(아직이면 null), moved = 새 기기로 옮긴 수(아직이면 null) */
  | { kind: 'checked'; check: WitnessCheck; reported: number | null; moved: number | null };

/**
 * 증인 기기(D-055·D053-M3a): 다른 기기가 새 기기를 승인하다가 "열 수 없는 키"를 만났는데 이 기기에도 그 키가 있을 때, 이 기기 키로 열어 본다.
 * - 열 수 없는 키: "이 기기도 열 수 없음"으로 알린다(그 등록에서만 유효).
 * - 열 수 있는 키: 사람이 새 기기 화면의 지문과 대조한 뒤에만 새 기기 공개키로 옮긴다(서버 공개키 바꿔치기 방지, 승인 화면과 같은 지문 표시).
 *   두 기기가 서로 다른 키만 열 수 있는 교차 교착도 이것으로 풀린다. 기기 폐기는 승인 중인 기기를 쓸 수 없을 때의 최후 수단으로만 안내한다.
 * 증명·래핑본은 화면 상태에만 있고 store에 남지 않는다.
 */
export function EnrollWitnessView() {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const ensureStepUp = useStepUp();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [same, setSame] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recovery = { stepUp: ensureStepUp };

  /** 증인 증명 불일치·지문 불일치는 처음(확인)부터 다시 */
  const failed = (e: unknown) => {
    if (e instanceof FingerprintMismatch) {
      setError(
        '새 기기의 키가 대조한 지문과 다릅니다. 키를 옮기지 않았습니다. 승인 중인 기기에서 이 등록을 취소하고 새 기기에서 다시 요청해 주세요.',
      );
      return setState({ kind: 'idle' });
    }
    const v = describeError(e);
    setError(v.message);
    if (v.code === 'witness_proof_invalid' || v.code === 'fingerprint_mismatch') setState({ kind: 'idle' });
  };

  const check = async () => {
    setError(null);
    if (!(await ensureStepUp())) return;
    setBusy(true);
    try {
      const c = await dispatch(loadWitness(recovery));
      setSame(false);
      // 서버가 200 + 빈 목록을 줄 수 있다(재검토 I4): 확인할 키가 없다는 안내로
      setState(
        c && c.unopenable.length + c.openable.length > 0
          ? { kind: 'checked', check: c, reported: null, moved: null }
          : { kind: 'none' },
      );
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const report = async (s: Extract<State, { kind: 'checked' }>) => {
    setBusy(true);
    setError(null);
    try {
      const n = await dispatch(reportUnopenable(s.check.enrollmentId, s.check.unopenable, s.check.proof, recovery));
      setState({ ...s, reported: n });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  const move = async (s: Extract<State, { kind: 'checked' }>) => {
    if (!same) return;
    setBusy(true);
    setError(null);
    try {
      const r = await dispatch(
        moveOpenableKeys(
          s.check.enrollmentId,
          { deviceId: s.check.newDevice.id, fingerprint: s.check.newDevice.fingerprint },
          recovery,
        ),
      );
      setState({ ...s, moved: r.moved + r.skipped });
    } catch (e) {
      failed(e);
    } finally {
      setBusy(false);
    }
  };

  if (!sec?.totpEnabled) return <TotpRequiredNotice action="열 수 없는 키 확인" />;
  if (!sec.sessionDeviceId)
    return (
      <Notice tone="warning">
        이 세션에 연결된 기기가 없어 확인할 수 없습니다. 이미 등록된 기기에서 확인해 주세요.{' '}
        <Link to="/security">보안 설정</Link>
      </Notice>
    );

  const c = state.kind === 'checked' ? state : null;
  const allDone =
    c !== null &&
    (c.check.unopenable.length === 0 || c.reported !== null) &&
    (c.check.openable.length === 0 || c.moved !== null);

  return (
    <section className={styles.panel} aria-labelledby="witness-h">
      <h2 id="witness-h" className={styles.subtitle}>
        열 수 없는 키 확인
      </h2>
      <p className={styles.muted}>
        다른 기기에서 새 기기를 승인하는 중에 그 기기가 열 수 없는 키가 있고, 같은 키가 이 기기에도 있을 때 씁니다. 이
        기기 키로 열어 보고, 이 기기로도 열 수 없는 키는 알리고, 열 수 있는 키는 새 기기로 옮깁니다. 지금 진행 중인
        등록에서만 쓰입니다.
      </p>
      {state.kind === 'idle' ? (
        <Button loading={busy} onClick={() => void check()}>
          이 기기로 확인
        </Button>
      ) : null}
      {state.kind === 'none' ? (
        <Notice role="status" tone="info">
          지금 이 기기에서 확인할 키가 없습니다.
        </Notice>
      ) : null}
      {c ? (
        <div className={styles.stack}>
          {c.check.unopenable.length > 0 && c.reported === null ? (
            <>
              <Notice role="alert" tone="warning">
                이 기기로도 열 수 없는 키가 {c.check.unopenable.length}개 있습니다. 알리면 승인 중인 기기에서 이 키들을
                이 등록에서만 복구 불가로 처리하고 재입력 대상으로 표시할 수 있습니다.
              </Notice>
              <Button loading={busy} onClick={() => void report(c)}>
                이 기기도 열 수 없다고 알리기
              </Button>
            </>
          ) : null}
          {c.reported !== null ? (
            <Notice role="status" tone="success">
              열 수 없는 키 {c.reported}개를 알렸습니다.
            </Notice>
          ) : null}
          {c.check.openable.length > 0 && c.moved === null ? (
            <>
              <Notice role="alert" tone="warning">
                이 기기는 키 {c.check.openable.length}개를 열 수 있습니다. 이 키는 알리지 않고 새 기기로 옮깁니다. 새
                기기를 지금 본인이 직접 들고 있을 때만, 새 기기 화면의 지문과 아래 16묶음이 모두 같은지 하나씩 대조한 뒤
                옮기세요. 다르면 옮기지 말고 승인 중인 기기에서 등록을 취소하세요.
              </Notice>
              <p className={styles.muted}>
                {c.check.newDevice.label ?? PLATFORM_LABEL[c.check.newDevice.platform] ?? '새 기기'}
              </p>
              <Fingerprint value={c.check.newDevice.fingerprint} label="새 기기 지문" />
              <Checkbox checked={same} onCheckedChange={setSame} label="새 기기 화면의 지문과 모두 같습니다" />
              <Button loading={busy} disabled={!same} onClick={() => void move(c)}>
                열 수 있는 키 {c.check.openable.length}개를 새 기기로 옮기기
              </Button>
            </>
          ) : null}
          {c.moved !== null ? (
            <Notice role="status" tone="success">
              키 {c.moved}개를 새 기기로 옮겼습니다.
            </Notice>
          ) : null}
          {allDone ? (
            <Notice role="status" tone="success">
              승인 중인 기기에서 [다시 시도]를 눌러 주세요.
            </Notice>
          ) : null}
          <p className={styles.muted}>
            승인 중인 기기를 더 쓸 수 없을 때(분실·고장)만 <Link to="/security/devices">기기 관리</Link>에서 그 기기를
            폐기하세요. 폐기는 되돌릴 수 없고, 그 기기만 열 수 있던 항목은 다시 입력해야 합니다. 승인 중인 기기를
            폐기하면 진행 중인 이 등록도 취소되므로, 새 기기에서 다시 요청해 이 기기에서 승인해야 합니다.
          </p>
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
