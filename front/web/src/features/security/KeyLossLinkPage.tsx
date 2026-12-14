import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { AuthCard, Button, Notice } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../platform/api/errors';
import { useCancelKeyLossByLinkMutation, useDeclareKeyLossMutation } from './api';
import { formatUntil } from './model/keyLoss';

const tokenOf = (hash: string) => /[#&]token=([A-Za-z0-9_-]{20,100})/.exec(hash)?.[1] ?? null;

/**
 * 메일 링크 화면(로그인 없이 연다, DB 0076). declare: 분실 선언 시작, cancel: 선언 취소.
 * 링크를 여는 것만으로 실행하지 않고 버튼을 누를 때 보낸다(메일 미리보기·링크 검사가 열어도 선언되지 않게).
 */
export function KeyLossLinkPage({ mode }: { mode: 'declare' | 'cancel' }) {
  const { hash } = useLocation();
  const token = useMemo(() => tokenOf(hash), [hash]);
  const [declare, d] = useDeclareKeyLossMutation();
  const [cancel, c] = useCancelKeyLossByLinkMutation();
  const [until, setUntil] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!token) return;
    setError(null);
    try {
      if (mode === 'declare') setUntil((await declare({ body: { token } }).unwrap()).cooldownUntil);
      else await cancel({ body: { token } }).unwrap();
      setDone(true);
    } catch (e) {
      setError(errorOf(e).message);
    }
  };

  return (
    <AuthCard
      title={mode === 'declare' ? '기기 분실 선언' : '기기 분실 선언 취소'}
      footer={<Link to="/security">보안 설정으로</Link>}
    >
      {!token ? (
        <Notice role="alert" tone="danger">
          링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요.
        </Notice>
      ) : done ? (
        <Notice role="status" tone="success">
          {mode === 'declare'
            ? `선언했습니다. 등록한 모든 기기의 로그인을 끊었습니다. ${until ? formatUntil(until) : '24시간 뒤'} 이후 로그인해 보안 설정에서 이 기기를 첫 기기로 등록하세요. 취소 링크를 메일로 보냈습니다.`
            : '분실 선언을 취소했습니다. 기존 기기로 다시 로그인해 쓰면 됩니다.'}
        </Notice>
      ) : (
        <div className={page.stack}>
          <p className={page.muted}>
            {mode === 'declare'
              ? '선언하면 등록한 모든 기기의 로그인이 바로 끊기고, 24시간 동안 그 기기를 쓸 수 없습니다. 24시간 뒤 새 기기를 첫 기기로 등록하면 이전 기기는 모두 폐기됩니다. 그 전에는 언제든 취소할 수 있습니다.'
              : '분실 선언을 취소하면 기존 기기를 그대로 다시 쓸 수 있습니다.'}
          </p>
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button
            block
            variant={mode === 'declare' ? 'danger' : 'primary'}
            loading={d.isLoading || c.isLoading}
            onClick={() => void submit()}
          >
            {mode === 'declare' ? '분실 선언하기' : '분실 선언 취소하기'}
          </Button>
        </div>
      )}
    </AuthCard>
  );
}
