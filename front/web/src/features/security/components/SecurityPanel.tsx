import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import QRCode from 'qrcode';
import { Badge, Button, DotIcon, MaskedText, Notice, Panel, QrCode, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { apiErrorOf, authApi } from '../../../platform/api';
import { keystore } from '../../../platform/keystore';
import { selectSession, sessionActions } from '../../../state/sessionSlice';
import { useAppDispatch, useAppSelector } from '../../../state/store';
import { deviceState, registerThisDeviceFirst, type DeviceState } from '../flows';
import { useGetKeyLossStatusQuery } from '../api';
import { lossReady, lossWaiting } from '../model/keyLoss';
import { KeyLossPanel } from './KeyLossPanel';
import { useStepUp } from './StepUp';
import styles from './security.module.css';

// QrCode 의 effect 의존성이라 모듈에서 한 번만 만든다
const toDataUrl = (t: string) => QRCode.toDataURL(t, { margin: 1, width: 192 });

/** 보안 설정: 2단계 인증(TOTP) 등록·복구 코드, 이 기기의 암호 키 등록. 둘 다 있어야 고객 민감 정보를 다룰 수 있다 */
export function SecurityPanel({ extra }: { extra?: ReactNode } = {}) {
  return (
    <div className={page.stack}>
      <TotpSection />
      {extra}
      <DeviceSection />
      <KeyLossPanel />
      <Panel as="nav" aria-label="기기·키 관리">
        <Link to="/security/devices">내 기기 관리(추가·승인·폐기)</Link>
      </Panel>
    </div>
  );
}

function TotpSection() {
  const { me, accessToken } = useAppSelector(selectSession);
  const dispatch = useAppDispatch();
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me || !accessToken) return null;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(apiErrorOf(e).message);
    } finally {
      setBusy(false);
    }
  };
  const confirm = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await authApi.totpConfirm(accessToken, code.trim());
      setCodes(r.recoveryCodes);
      setSetup(null);
      dispatch(sessionActions.setSession({ accessToken, me: await authApi.me(accessToken), guard: true }));
    });
  };

  return (
    <Panel
      title="2단계 인증"
      actions={
        <Badge size="md" tone={me.security.totpEnabled ? 'success' : 'warning'} icon={<DotIcon />}>
          {me.security.totpEnabled ? '사용 중' : '설정 필요'}
        </Badge>
      }
    >
      {codes ? (
        <>
          <Notice tone="warning">
            복구 코드는 지금 한 번만 보입니다. 인증 앱을 잃었을 때 로그인에 쓰니 안전한 곳에 적어 두세요.
          </Notice>
          <ol className={styles.codes} aria-label="복구 코드">
            {codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ol>
          <Button variant="secondary" onClick={() => setCodes(null)}>
            적어 두었습니다
          </Button>
        </>
      ) : me.security.totpEnabled ? (
        <p className={page.muted}>로그인과 민감 정보 열람 때 인증 앱의 코드를 확인합니다.</p>
      ) : setup ? (
        <form className={page.stack} onSubmit={confirm} noValidate>
          <p className={page.muted}>
            인증 앱(Google Authenticator 등)으로 아래 QR 코드를 찍은 뒤, 앱에 뜬 6자리 코드를 입력하세요.
          </p>
          <QrCode text={setup.otpauthUri} toDataUrl={toDataUrl} alt="인증 앱 등록용 QR 코드" />
          <span id="totp-key-label" className={page.label}>
            QR을 찍을 수 없으면 앱에서 &lsquo;설정 키 입력&rsquo;을 고르고 이 키를 넣으세요
          </span>
          <MaskedText labelledBy="totp-key-label" className={page.secret}>
            {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
          </MaskedText>
          <TextField
            label="인증 코드"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <Button type="submit" block loading={busy} disabled={!/^\d{6}$/.test(code.trim())}>
            등록 완료
          </Button>
        </form>
      ) : (
        <>
          <p className={page.muted}>
            고객 민감 정보(주민번호·계좌 등)를 열거나, 새 기기를 승인하거나, 키 분실을 선언하려면 2단계 인증이
            필요합니다.
          </p>
          <Button loading={busy} onClick={() => void run(async () => setSetup(await authApi.totpSetup(accessToken)))}>
            설정 시작
          </Button>
        </>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}

function DeviceSection() {
  const { me, accessToken } = useAppSelector(selectSession);
  const ensureStepUp = useStepUp();
  const [raw, setState] = useState<DeviceState | null>(null);
  const loss = useGetKeyLossStatusQuery(undefined, { skip: !me });
  // 분실 선언 중에는 이전 기기가 아직 active 라 '다른 기기 승인'·'이 기기 연결' 안내가 맞지 않다(유예 중에는 연결도 막힌다):
  // 유예 중이면 안내를 숨기고(KeyLossPanel 이 설명), 유예가 끝났으면 첫 기기 등록(서버가 이전 기기를 폐기하고 새로 시작)으로 본다
  const stale = raw?.kind === 'none_other' || raw?.kind === 'local_unlinked';
  const state: DeviceState | null = stale && lossReady(loss.data) ? { kind: 'none_first' } : raw;
  const waiting = lossWaiting(loss.data);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!me || !accessToken) return;
    let alive = true;
    deviceState(accessToken, me)
      .then((s) => alive && setState(s))
      .catch((e: unknown) => alive && setError(apiErrorOf(e).message));
    void keystore.persisted().then((p) => alive && setPersisted(p));
    return () => {
      alive = false;
    };
  }, [me, accessToken]);
  if (!me) return null;

  const register = async () => {
    setBusy(true);
    setError(null);
    const label = navigator.userAgent.includes('Mobile') ? '휴대폰 브라우저' : '데스크톱 브라우저';
    try {
      try {
        await registerThisDeviceFirst(label);
      } catch (e) {
        // 분실 파기 뒤 재시작은 최근 2단계 인증이 필요하다(서버 403 mfa_required) → 본인 확인 뒤 한 번 다시
        if (!(e instanceof Error && 'status' in e && apiErrorOf(e).code === 'mfa_required')) throw e;
        if (!(await ensureStepUp())) throw e;
        await registerThisDeviceFirst(label);
      }
      void loss.refetch();
    } catch (e) {
      setError(e instanceof Error && !('status' in e) ? e.message : apiErrorOf(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      title="이 기기의 암호 키"
      actions={
        state ? (
          <Badge size="md" tone={state.kind === 'linked' ? 'success' : 'warning'} icon={<DotIcon />}>
            {state.kind === 'linked' ? '등록됨' : '등록 필요'}
          </Badge>
        ) : null
      }
    >
      <p className={page.muted}>
        고객 민감 정보는 이 기기에서 암호화되고, 등록된 기기에서만 풀 수 있습니다. 서버는 원문을 볼 수 없습니다.
      </p>
      {state?.kind === 'none_first' ? (
        <Button loading={busy} onClick={() => void register()}>
          이 기기를 첫 기기로 등록
        </Button>
      ) : state?.kind === 'none_other' && !waiting ? (
        <Notice tone="warning">
          이미 다른 기기가 등록되어 있습니다. 새 기기를 추가하려면 기존 기기의 승인이 필요합니다.{' '}
          <Link to="/security/devices/add">이 기기 추가 요청하기</Link>
        </Notice>
      ) : state?.kind === 'pending' ? (
        <Notice tone="info">
          이 기기의 추가 요청이 진행 중입니다. <Link to="/security/devices/add">진행 상태 보기</Link>
        </Notice>
      ) : state?.kind === 'local_unlinked' && !waiting ? (
        <Notice tone="warning">
          이 기기의 키가 이 세션에 연결되지 않았습니다. <Link to="/security/devices/add">이 기기 연결하기</Link>
        </Notice>
      ) : null}
      {state?.kind === 'linked' && persisted === false ? (
        <Notice tone="warning">
          브라우저가 저장 공간을 영구 보관으로 허용하지 않았습니다. 브라우저 데이터를 지우면 이 기기의 키를 잃습니다.
        </Notice>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}
