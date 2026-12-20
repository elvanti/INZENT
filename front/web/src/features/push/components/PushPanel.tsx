import { useEffect, useState } from 'react';
import { Button, InlineNotice, Panel } from '@inzent/ui';
import { errorOf } from '../../../platform/api/errors';
import {
  useDeletePushSubscriptionMutation,
  useGetPushConfigQuery,
  useCheckPushSubscriptionMutation,
  usePutPushSubscriptionMutation,
  useSendPushTestMutation,
} from '../api';
import {
  currentPush,
  iosNeedsHomeScreen,
  notificationPermission,
  pushSupported,
  subscribePush,
  unsubscribePush,
} from '../browser';
import { useAppSelector, useSameSession } from '../../../state/store';
import styles from './push.module.css';

type State = 'checking' | 'unsupported' | 'denied' | 'off' | 'on';

/** 상담 일정 알림(웹 푸시) 켜기·끄기·시험. 서버에 알림 키가 없으면 보이지 않는다 */
export function PushPanel() {
  const config = useGetPushConfigQuery(undefined, { refetchOnMountOrArgChange: true });
  const me = useAppSelector((s) => s.session.me);
  const publicKey = config.currentData?.publicKey;
  if (!config.currentData?.available || !publicKey || !me) return null;
  return <DevicePush key={me.user.id + '/' + me.activeTenantId + '/' + publicKey} publicKey={publicKey} />;
}
function DevicePush({ publicKey }: { publicKey: string }) {
  const [check] = useCheckPushSubscriptionMutation();
  const [put] = usePutPushSubscriptionMutation();
  const [remove] = useDeletePushSubscriptionMutation();
  const [test] = useSendPushTestMutation();
  const sameSession = useSameSession();
  const [state, setState] = useState<State>('checking');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      if (!pushSupported()) return setState('unsupported');
      if (notificationPermission() === 'denied') return setState('denied');
      try {
        const sub = await currentPush(publicKey);
        if (!alive) return;
        const on = sub && (await check({ body: sub }).unwrap()).registered;
        if (alive) setState(on ? 'on' : 'off');
      } catch {
        if (alive) {
          setState('off');
          setMessage({ tone: 'danger', text: '이 기기의 알림 등록을 확인하지 못했습니다. 다시 켜 주세요.' });
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [check, publicKey]);
  if (state === 'checking') return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      // 브라우저 구독 오류(DOMException)는 영어 문구라 바꿔 보인다
      const text =
        typeof DOMException !== 'undefined' && e instanceof DOMException
          ? '이 브라우저가 알림 구독을 받지 않았습니다. 잠시 뒤 다시 시도해 주세요.'
          : errorOf(e).message;
      setMessage({ tone: 'danger', text });
    } finally {
      setBusy(false);
    }
  };
  const turnOn = () =>
    run(async () => {
      try {
        const same = sameSession();
        const sub = await subscribePush(publicKey);
        // 권한·구독을 기다리는 동안 조직을 바꿨으면 이전 조직에서 시작한 등록을 새 조직 토큰으로 보내지 않는다
        if (!same()) return;
        await put({ body: sub }).unwrap();
        setState('on');
        setMessage({ tone: 'success', text: '이 기기에서 상담 알림을 받습니다.' });
      } finally {
        if (notificationPermission() === 'denied') setState('denied');
      }
    });
  const turnOff = () =>
    run(async () => {
      const endpoint = await unsubscribePush();
      setState('off');
      if (endpoint) await remove({ body: { endpoint } }).unwrap();
    });
  const sendTest = () =>
    run(async () => {
      const sub = await currentPush(publicKey);
      if (!sub) {
        setState('off');
        throw new Error('알림을 다시 켜 주세요.');
      }
      const r = await test({ body: sub }).unwrap();
      if (r.sent) {
        setMessage({ tone: 'success', text: '시험 알림을 보냈습니다. 잠시 뒤 이 기기에 뜹니다.' });
        return;
      }
      const { registered } = await check({ body: sub }).unwrap();
      if (!registered) setState('off');
      setMessage({
        tone: 'danger',
        text: registered ? '시험 알림을 보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.' : '알림을 다시 켜 주세요.',
      });
    });

  const text = {
    unsupported: iosNeedsHomeScreen()
      ? '아이폰·아이패드는 Safari 공유 버튼 → "홈 화면에 추가"로 설치한 앱에서 알림을 켤 수 있습니다.'
      : '이 브라우저에서는 알림을 받을 수 없습니다.',
    denied: '이 사이트의 알림이 브라우저 설정에서 막혀 있습니다. 설정에서 허용한 뒤 다시 와 주세요.',
    off: '상담 시각 전에 이 기기로 알림을 받습니다. 알림에는 고객 이름이 나오지 않습니다.',
    on: '이 기기에서 상담 알림을 받습니다. 알릴 시점은 상담마다 "미리 알림"에서 고릅니다.',
  }[state];

  return (
    <Panel title="상담 알림">
      <div className={styles.row}>
        <p className={styles.text}>{text}</p>
        <div className={styles.actions}>
          {state === 'off' ? (
            <Button onClick={() => void turnOn()} disabled={busy}>
              이 기기에서 알림 켜기
            </Button>
          ) : null}
          {state === 'on' ? (
            <>
              <Button variant="secondary" onClick={() => void sendTest()} disabled={busy}>
                시험 알림 보내기
              </Button>
              <Button variant="ghost" onClick={() => void turnOff()} disabled={busy}>
                이 기기 알림 끄기
              </Button>
            </>
          ) : null}
        </div>
      </div>
      {message ? (
        <InlineNotice role={message.tone === 'danger' ? 'alert' : 'status'} tone={message.tone}>
          {message.text}
        </InlineNotice>
      ) : null}
    </Panel>
  );
}
