import { Panel } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import type { CustomerSubmission } from '../unclaimed';
import { CoverageResultView } from './components/CoverageResultView';
import type { SavedPolicyLike } from './model/analysis';
import { useCoverageResult } from './useCoverageResult';

/**
 * 고객 상세 [보장분석 전체 보기](2026-12-11 사용자 결정: 보장분석 탭을 없애고 가입내역에서 한다 → 2026-12-26 시안 08 카드에서 연다).
 * 고객 링크 조회로 받은 계약과 [증권 글 붙여 넣기]로 저장한 증권 카드를 합쳐 분석한다. 입력 칸은 없다(붙여 넣기는 카드 쪽).
 */
export function CoverageSection({
  customerId,
  data,
  saved,
}: {
  customerId: string;
  data: CustomerSubmission;
  saved: readonly SavedPolicyLike[];
}) {
  const result = useCoverageResult(customerId, data, saved);
  return (
    <Panel title="보장분석">
      {data.kind === 'loading' ? (
        <p role="status">고객 조회 결과를 여는 중…</p>
      ) : result ? (
        <div className={page.stack}>
          <CoverageResultView result={result} />
        </div>
      ) : (
        <p className={page.muted}>
          고객 링크로 조회하거나 [증권 글 붙여 넣기]로 증권 카드를 저장하면 보장분석이 여기에 나옵니다.
        </p>
      )}
    </Panel>
  );
}
