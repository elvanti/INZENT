import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Button, Notice } from '@bozone/ui';
import { AuthCard, fragmentToken } from '../../auth';
import { useAppDispatch } from '../../../state/store';
import { cancelKeyLossByToken, declareKeyLossByToken } from '../flows';
import { fmtTime, keyLossError } from '../model/messages';

/**
 * 메일 링크 화면(로그인 불필요): /key-loss/declare#token= 선언, /key-loss/cancel#token= 취소.
 * 메일 스캐너가 링크를 열어도 선언되지 않도록 자동 제출하지 않고 버튼을 누를 때만 보낸다. 토큰은 store에 넣지 않는다.
 */
export function KeyLossLinkView({ mode }: { mode: 'declare' | 'cancel' }) {
  const { hash } = useLocation();
  const token = useMemo(() => fragmentToken(hash), [hash]);
  const dispatch = useAppDispatch();
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'declare') {
        const r = await dispatch(declareKeyLossByToken(token));
        setResult(
          `분실을 선언했습니다. ${fmtTime(r.cooldownUntil)}까지(24시간) 취소할 수 있고, 취소 링크를 메일로 보냈습니다. 그 뒤 잃은 키가 파기됩니다.`,
        );
      } else {
        await dispatch(cancelKeyLossByToken(token));
        setResult('분실 선언을 취소했습니다. 키와 데이터는 그대로입니다. 다시 로그인해 쓰시면 됩니다.');
      }
    } catch (e) {
      setError(keyLossError(e).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title={mode === 'declare' ? '키 분실 선언' : '키 분실 선언 취소'}
      footer={<Link to="/login">로그인으로</Link>}
    >
      {!token ? (
        <Notice role="alert" tone="danger">
          링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요.
        </Notice>
      ) : result ? (
        <Notice role="status" tone="success">
          {result}
        </Notice>
      ) : (
        <>
          <Notice tone="warning">
            {mode === 'declare'
              ? '선언하면 24시간 뒤 이전 키와 그 키로만 열 수 있던 고객 민감 정보가 파기됩니다. 기기를 하나라도 갖고 있다면 선언하지 말고 그 기기에서 새 기기를 승인하세요.'
              : '분실 선언을 취소하면 이전 키와 데이터를 그대로 씁니다.'}
          </Notice>
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button
            block
            size="lg"
            variant={mode === 'declare' ? 'danger' : 'primary'}
            loading={busy}
            onClick={() => void submit()}
          >
            {mode === 'declare' ? '분실 선언 확정' : '분실 선언 취소'}
          </Button>
        </>
      )}
    </AuthCard>
  );
}
