import { useState } from 'react';
import { Link } from 'react-router';
import { Button, Notice } from '@bozone/ui';
import { TotpRequiredNotice, useStepUp } from '../../security';
import { selectSession } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { loadWitness, reportUnopenable, type WitnessCheck } from '../flows';
import { describeError } from '../model/describe';
import styles from './devices.module.css';

type State =
  | { kind: 'idle' }
  | { kind: 'none' }
  | { kind: 'checked'; check: WitnessCheck }
  | { kind: 'reported'; count: number; openable: number };

/**
 * 증인 기기(D-055): 다른 기기가 새 기기를 승인하다가 "열 수 없는 키"를 만났는데 이 기기에도 그 키가 있을 때, 이 기기 키로 열어 본다.
 * 열 수 없는 키만 "이 기기도 열 수 없음"으로 알린다(그 등록에서만 유효). 열 수 있는 키가 있으면 알리지 않고 이 기기에서 승인하도록 안내한다.
 * 증명·래핑본은 화면 상태에만 있고 store에 남지 않는다.
 */
export function EnrollWitnessView() {
  const dispatch = useAppDispatch();
  const sec = useAppSelector((s) => selectSession(s).me?.security);
  const ensureStepUp = useStepUp();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recovery = { stepUp: ensureStepUp };

  const check = async () => {
    setError(null);
    if (!(await ensureStepUp())) return;
    setBusy(true);
    try {
      const c = await dispatch(loadWitness(recovery));
      setState(c ? { kind: 'checked', check: c } : { kind: 'none' });
    } catch (e) {
      setError(describeError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const report = async (c: WitnessCheck) => {
    setBusy(true);
    setError(null);
    try {
      const n = await dispatch(reportUnopenable(c.enrollmentId, c.unopenable, c.proof, recovery));
      setState({ kind: 'reported', count: n, openable: c.openable.length });
    } catch (e) {
      const v = describeError(e);
      if (v.code !== 'device_proof_invalid') return setError(v.message);
      // 증인 증명 불일치는 폐기 PoP와 코드가 같다(device_proof_invalid) — 증인 경로 문구로, 확인부터 다시
      setError('증인 확인 값이 맞지 않습니다. [이 기기로 확인]부터 다시 해 주세요.');
      setState({ kind: 'idle' });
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

  return (
    <section className={styles.panel} aria-labelledby="witness-h">
      <h2 id="witness-h" className={styles.subtitle}>
        열 수 없는 키 확인
      </h2>
      <p className={styles.muted}>
        다른 기기에서 새 기기를 승인하는 중에 그 기기가 열 수 없는 키가 있고, 같은 키가 이 기기에도 있을 때 씁니다. 이
        기기 키로 열어 보고, 이 기기로도 열 수 없는 키만 알립니다. 알림은 지금 진행 중인 등록에서만 쓰입니다.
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
      {state.kind === 'checked' ? (
        <div className={styles.stack}>
          {state.check.openable.length > 0 ? (
            <Notice role="alert" tone="warning">
              이 기기는 키 {state.check.openable.length}개를 열 수 있습니다. 그 키는 알리지 않습니다. 승인 중인 등록을
              취소하고 새 기기에서 다시 요청한 뒤 이 기기에서 승인해 주세요. 이 기기에서 승인해도 다른 키 때문에
              막히면(두 기기가 서로 다른 키만 열 수 있는 경우) <Link to="/security/devices">기기 관리</Link>에서 한쪽
              기기를 폐기한 뒤 진행해 주세요. 폐기한 기기만 열 수 있던 항목은 다시 입력해야 합니다.
            </Notice>
          ) : null}
          {state.check.unopenable.length > 0 ? (
            <>
              <Notice role="alert" tone="warning">
                이 기기로도 열 수 없는 키가 {state.check.unopenable.length}개 있습니다. 알리면 승인 중인 기기에서 이
                키들을 이 등록에서만 복구 불가로 처리하고 재입력 대상으로 표시할 수 있습니다.
              </Notice>
              <Button loading={busy} onClick={() => void report(state.check)}>
                이 기기도 열 수 없다고 알리기
              </Button>
            </>
          ) : null}
        </div>
      ) : null}
      {state.kind === 'reported' ? (
        <Notice role="status" tone="success">
          키 {state.count}개를 알렸습니다. 승인 중인 기기에서 [다시 시도]를 눌러 주세요.
          {state.openable > 0
            ? ' 이 기기가 열 수 있는 키는 알리지 않았으니, 그 키 때문에 다시 막히면 이 기기에서 승인해 주세요.'
            : ''}
        </Notice>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </section>
  );
}
