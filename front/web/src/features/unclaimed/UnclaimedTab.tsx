import { lacksSilsonPeriods } from '@yuzu/shared';
import { Notice, Panel } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { ResultLists } from './components/ResultLists';
import type { UnclaimedState } from './useUnclaimed';
import type { CustomerSubmission } from './useCustomerSubmission';

/**
 * 미청구 보험금 결과: 고객 제출본으로 판정 → [청구]·[해당 없음].
 * 판정 상태(state)는 고객 상세 조회 결과가 쥔다(요약·카드·이 화면이 결정 파일을 한 번만 연다).
 */
export function UnclaimedTab({ data, state }: { data: CustomerSubmission; state: UnclaimedState }) {
  const {
    decisions,
    error,
    submission,
    tidied,
    policies,
    policyEnds,
    result,
    lapsedPolicies,
    claimed,
    busyKey,
    change,
    claim,
    now,
  } = state;
  return (
    <div className={page.stack}>
      {/* 제출본 열기 오류는 탭 묶음이 한 번만 알린다 */}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      {data.kind === 'none' ? (
        <Panel title="미청구 보험금">
          <p className={page.muted}>고객이 조회 결과를 보내면 여기에 두 목록이 나옵니다.</p>
        </Panel>
      ) : submission && result ? (
        <>
          {Object.keys(policyEnds ?? {}).some(
            (id) =>
              id.startsWith('credit4u:') &&
              id.includes('#') &&
              !tidied.some((p) => p.riders.some((r) => r.riderId === id)),
          ) ? (
            <Notice tone="warning">
              이전 특약과 일치하는지 확인할 수 없는 실효일은 적용하지 않았습니다. 해당 특약의 종료일을 다시 확인해
              주세요.
            </Notice>
          ) : null}
          {/* 정리 전 계약으로 본다(정리가 겹친 담보를 지우면 담보 수를 덜 셀 수 있다) */}
          {lacksSilsonPeriods(submission.insurance.policies) ? (
            <Notice>
              예전 조회 결과라 실손 담보별 보장 기간 없이 계약 기간으로 판정했습니다. 고객에게 새 링크를 보내 다시
              조회하면 담보 기간으로 판정합니다.
            </Notice>
          ) : null}
          <ResultLists
            result={result}
            submission={submission}
            claimed={claimed}
            busyKey={decisions?.value ? busyKey : 'decisions-unavailable'}
            onClaim={(c) => void claim(c)}
            onDismiss={(c) => void change(c.key, { [c.key]: { decision: 'not_applicable', decidedAt: now() } })}
            onRestore={(key) => void change(key, { [key]: null })}
            policies={policies}
            lapsedPolicies={lapsedPolicies}
            onSetEnd={decisions?.value ? (id, end) => void change(`end:${id}`, {}, { [id]: end }) : undefined}
          />
        </>
      ) : data.kind === 'error' ? null : (
        <p role="status">결과를 여는 중…</p>
      )}
    </div>
  );
}
