// 고객의 가장 최근 제출본을 이 기기에서 한 번 연다. 고객 상세의 탭들(가입내역·미청구·고지의무)이 같이 쓴다.
import { useEffect, useState } from 'react';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useStepUp } from '../security';
import { useListUnclaimedLinksQuery } from './api';
import { loadSubmission } from './flows';
import type { UnclaimedSubmission } from './model/customerFlow';

export type CustomerSubmission =
  | { kind: 'loading' }
  | { kind: 'none' }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; fileId: string; submission: UnclaimedSubmission };

/**
 * quiet: 본인 확인 창을 띄우지 않는다(고객 목록처럼 여러 고객을 한꺼번에 열 때). 2단계 인증이 없으면 오류로 둔다.
 */
export function useCustomerSubmission(
  customerId: string,
  { quiet = false }: { quiet?: boolean } = {},
): CustomerSubmission {
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const links = useListUnclaimedLinksQuery({ id: customerId }, { skip: !customerId });
  // data 가 아니라 currentData: 고객을 바꾼 사이 이전 고객 목록(→ 이전 고객 제출본)을 내주지 않는다
  const current = links.currentData;
  const inputFileId = current?.items.find((l) => l.status === 'submitted' && l.inputFileId)?.inputFileId ?? null;
  const [state, setState] = useState<{ fileId: string; value: CustomerSubmission } | null>(null);

  useEffect(() => {
    if (!inputFileId) return;
    let alive = true;
    // 제출본 키는 로그인 때 한 2단계 인증이면 된다. 그것도 없으면(mfa_required) 본인 확인 창을 띄우고 한 번만 다시 연다
    const open = () => dispatch(loadSubmission(inputFileId));
    open()
      .catch(async (e: unknown) => {
        // 버린 요청(고객을 바꿈)은 본인 확인을 띄우지 않는다. 띄우면 지금 고객의 확인 창 응답자를 덮는다
        if (!alive || quiet || errorOf(e).code !== 'mfa_required') throw e;
        if (!(await ensureStepUp({ force: true })) || !alive) throw e;
        return open();
      })
      .then(
        (submission) =>
          alive && setState({ fileId: inputFileId, value: { kind: 'ok', fileId: inputFileId, submission } }),
        (e: unknown) =>
          alive && setState({ fileId: inputFileId, value: { kind: 'error', message: errorOf(e).message } }),
      );
    return () => {
      alive = false;
    };
  }, [dispatch, ensureStepUp, inputFileId, quiet]);

  if (!current) return links.isError ? { kind: 'error', message: errorOf(links.error).message } : { kind: 'loading' };
  if (!inputFileId) return { kind: 'none' };
  return state && state.fileId === inputFileId ? state.value : { kind: 'loading' };
}
