import { useMemo, useState } from 'react';
import { evaluateDisclosure } from '@inzent/shared';
import { Button, DatePicker, Field, InlineNotice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { hiraHistoryOf, type CustomerSubmission } from '../unclaimed';
import { DisclosureReportView } from './components/DisclosureReportView';
import { DisclosurePage } from './DisclosurePage';

/**
 * 고객 상세 [고지의무] 탭: 고객 링크로 받은 심평원 5년 자료로 바로 판정한다.
 * 링크 자료가 없거나 쓸 수 없으면 이 고객으로 PDF를 올리거나 직접 입력해 판정한다(2026-12-11 사용자 요청).
 * 링크 자료가 있어도 [PDF·직접 입력으로 판정]으로 바꿀 수 있다(메뉴의 고지의무 판정을 없애고 여기서만 한다, 2026-12-11).
 */
export function DisclosureTab({ customerId, data }: { customerId: string; data: CustomerSubmission }) {
  const [referenceDate, setReferenceDate] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const sub = data.kind === 'ok' ? data.submission : null;
  const history = useMemo(() => (sub ? hiraHistoryOf(sub) : null), [sub]);
  const result = useMemo(() => {
    if (!sub || !history || sub.version === 1) return null;
    try {
      // 기준일을 비우면 조회한 날(링크 자료에는 출력일이 없다)
      return { report: evaluateDisclosure(history, { referenceDate: referenceDate ?? sub.medical.range.to }) };
    } catch (e) {
      return { error: e instanceof Error ? e.message : '판정에 실패했습니다.' };
    }
  }, [sub, history, referenceDate]);

  if (data.kind === 'loading') return <p role="status">고지의무 자료를 여는 중…</p>;
  if (result && manual)
    return (
      <div className={page.stack}>
        <div>
          <Button variant="secondary" onClick={() => setManual(false)}>
            링크 조회 결과로 판정
          </Button>
        </div>
        <DisclosurePage customerId={customerId} />
      </div>
    );
  if (!result)
    return (
      <div className={page.stack}>
        {/* 링크 오류는 탭 묶음이 한 번만 알린다 */}
        {data.kind === 'error' ? null : (
          <p className={page.muted}>
            {data.kind === 'none'
              ? '고객 링크로 조회하면 그 결과(심평원 5년)로 바로 판정합니다. 지금은 아래에서 PDF를 올리거나 직접 입력해 판정할 수 있습니다.'
              : '예전 형식(3년, 처방 없음) 조회 결과라 고지의무에 쓸 수 없습니다. 고객 링크로 다시 조회하거나 아래에서 PDF를 올리거나 직접 입력해 판정할 수 있습니다.'}
          </p>
        )}
        <DisclosurePage customerId={customerId} />
      </div>
    );
  return (
    <div className={page.stack}>
      <InlineNotice tone="warning">
        참고용 판정이며 실제 고지 여부는 보험사 청약서 질문과 심사로 정해집니다.
      </InlineNotice>
      <div>
        <Button variant="secondary" onClick={() => setManual(true)}>
          PDF·직접 입력으로 판정
        </Button>
      </div>
      <Panel as="div" title="기준일">
        <Field label="기준일(가입일) — 비우면 조회한 날" controlId="disc-tab-ref">
          {() => <DatePicker id="disc-tab-ref" aria-label="기준일" value={referenceDate} onChange={setReferenceDate} />}
        </Field>
        {result.error ? <InlineNotice tone="danger">{result.error}</InlineNotice> : null}
      </Panel>
      {result.report ? <DisclosureReportView report={result.report} /> : null}
    </div>
  );
}
