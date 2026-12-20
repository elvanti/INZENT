// @vitest-environment jsdom
// "청구 작성함" 배지도 '해당 없음'과 같은 기준으로 옛 결정 key 를 본다: 같은 날 외래 후보가 있으면 옛 key(입원·외래 구분 없음)는
// 외래 결정이라 입원 줄에 배지를 띄우지 않는다. 가짜 후보만 쓴다.
import { afterEach, expect, it } from 'vitest';
import { cleanup, render, within } from '@testing-library/react';
import type { UnclaimedCandidate, UnclaimedResult } from '@inzent/shared';
import { ResultLists } from '../src/features/unclaimed/components/ResultLists';
import type { UnclaimedSubmission } from '../src/features/unclaimed/model/customerFlow';

afterEach(cleanup);

const OLD = 'p1|SILSON|2025-03-10|가상의원';
const cand = (careType: 'outpatient' | 'inpatient', label: string): UnclaimedCandidate =>
  ({
    key: careType === 'inpatient' ? `${OLD}|inpatient` : OLD,
    policyId: 'p1',
    riderId: null,
    standardCode: 'SILSON',
    label,
    tier: 'claimable',
    urgent: false,
    deadline: '2028-03-10',
    daysLeft: 400,
    estimate: { amount: 20000, formula: '' },
    checks: [],
    reasons: [],
    event: { date: '2025-03-10', endDate: '2025-03-10', provider: '가상의원', careType, days: 1, visitIds: [careType] },
  }) as unknown as UnclaimedCandidate;

const submission = {
  fetchedAt: '2026-12-17T00:00:00Z',
  insurance: { policies: [], skipped: { notInsured: [], unmatchedRiders: 0 } },
} as unknown as UnclaimedSubmission;

const show = (candidates: UnclaimedCandidate[]) =>
  render(
    <ResultLists
      result={{ candidates, excluded: [], notEvaluated: [], paymentCheck: 'ok' } as unknown as UnclaimedResult}
      submission={submission}
      claimed={new Set([OLD])}
      busyKey={null}
      onClaim={() => {}}
      onDismiss={() => {}}
      onRestore={() => {}}
    />,
  );
const badgeOn = (label: string) =>
  within(document.querySelector<HTMLElement>(`li[aria-label=" ${label}"]`)!).queryByText('청구 작성함');

it('같은 날 외래 후보가 있으면 옛 key 로 작성한 청구는 외래 줄에만 배지를 띄운다', () => {
  show([cand('outpatient', '실손 외래'), cand('inpatient', '실손 입원')]);
  expect(badgeOn('실손 외래')).not.toBeNull();
  expect(badgeOn('실손 입원')).toBeNull();
});

it('외래 후보가 없으면 옛 key 로 작성한 청구는 입원 줄에 그대로 배지를 띄운다(구분 전 결정)', () => {
  show([cand('inpatient', '실손 입원')]);
  expect(badgeOn('실손 입원')).not.toBeNull();
});
