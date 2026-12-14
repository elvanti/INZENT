import { useState } from 'react';
import { Button, Notice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { useCancelKeyLossMutation, useGetKeyLossStatusQuery, useRequestKeyLossMutation } from '../api';
import { formatUntil, lossReady, lossWaiting } from '../model/keyLoss';
import { useStepUp } from './StepUp';

/**
 * 기기 분실 선언(DB 0076): 등록한 기기를 모두 잃어 기존 기기 승인으로 새 기기를 더할 수 없을 때.
 * 요청 → 메일 링크로 선언 → 24시간 유예(취소 가능) → 유예가 끝나면 이 기기를 첫 기기로 등록(이전 기기는 그때 폐기)
 */
export function KeyLossPanel() {
  const { data } = useGetKeyLossStatusQuery();
  const ensureStepUp = useStepUp();
  const [request, req] = useRequestKeyLossMutation();
  const [cancel, can] = useCancelKeyLossMutation();
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!data || data.status === 'none') return null;

  // 둘 다 최근 2단계 인증이 필요하다(서버 403 mfa_required). 먼저 본인 확인을 받고 부른다
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    if (!(await ensureStepUp())) return false;
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorOf(e).message);
      return false;
    }
  };

  return (
    <Panel title="기기 분실 선언">
      {lossWaiting(data) ? (
        <>
          <Notice tone="warning">
            분실 선언 유예 중입니다. 등록한 기기는 지금 쓸 수 없고, {formatUntil(data.cooldownUntil!)} 이후 이 기기를 첫
            기기로 등록할 수 있습니다. 그때 이전 기기는 모두 폐기됩니다.
          </Notice>
          <Button variant="secondary" loading={can.isLoading} onClick={() => void run(() => cancel().unwrap())}>
            분실 선언 취소
          </Button>
        </>
      ) : lossReady(data) ? (
        <Notice tone="info">
          유예가 끝났습니다. 위의 &lsquo;이 기기를 첫 기기로 등록&rsquo;을 누르면 이전 기기를 폐기하고 새로 시작합니다.
        </Notice>
      ) : sent ? (
        <Notice role="status" tone="success">
          계정 메일로 확인 링크를 보냈습니다. 30분 안에 링크를 열어 선언을 마쳐 주세요.
        </Notice>
      ) : (
        <>
          <p className={page.muted}>
            등록한 기기를 모두 잃어버려 다른 기기에서 승인할 수 없을 때 씁니다. 메일 링크로 선언하면 모든 기기의
            로그인이 바로 끊기고, 24시간 뒤 새 기기를 첫 기기로 등록할 수 있습니다. 기기 하나만 잃어버렸다면 남은 기기의
            &lsquo;내 기기 관리&rsquo;에서 그 기기를 폐기하세요.
          </p>
          <Button
            variant="danger"
            loading={req.isLoading}
            onClick={() => void run(() => request().unwrap()).then((ok) => ok && setSent(true))}
          >
            분실 선언 메일 받기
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
