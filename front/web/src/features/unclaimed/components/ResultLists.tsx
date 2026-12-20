import type { ExcludeReason, UnclaimedCandidate, UnclaimedPolicy, UnclaimedResult } from '@inzent/shared';
import { Button, DatePicker, Notice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import type { UnclaimedSubmission } from '../model/customerFlow';
import { EventGroup } from './CandidateCard';
import styles from './ResultLists.module.css';

const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const REASON: Record<ExcludeReason, string> = {
  expired: '청구 기한 지남',
  outside_contract: '계약 기간 밖',
  waiting_period: '면책·감액 기간',
  below_deductible: '자기부담금 이하',
  already_claimed: '이미 청구함',
  already_paid: '이미 지급받음',
  dismissed: '해당 없음',
  duplicate_silson: '중복 가입 합침',
  no_amount: '금액 없음',
  rider_excluded_name: '특약 제외 수술',
  no_rider: '해당 담보 없음',
  silson_not_claimable: '실손 청구 가능 아님',
};

/** 해지·실효 계약(또는 정상 계약의 소멸 특약) 한 줄: 설계사가 보험사에서 확인한 해지·실효(소멸)일을 넣는다 */
export interface LapsedPolicy {
  policy: UnclaimedPolicy;
  /** 있으면 계약이 아니라 이 특약의 종료일을 묻는다(날짜는 riderId 로 저장) */
  rider?: UnclaimedPolicy['riders'][number];
  /** 넣어 둔 해지·실효일 */
  end: string | null;
  /** 같은 보험사 실손 지급 기록으로 본 '최소 이날까지 유지'(참고) */
  aliveUntil: string | null;
}

/** ② 결과: 실손 · 청구 가능 / 정액 · 확인 필요 두 목록 + 접힌 영역(해당 없음·판정하지 못한 특약·제외된 건) */
export function ResultLists({
  result,
  submission,
  claimed,
  busyKey,
  onClaim,
  onDismiss,
  onRestore,
  policies = submission.insurance.policies,
  lapsedPolicies = [],
  onSetEnd,
}: {
  result: UnclaimedResult;
  submission: UnclaimedSubmission;
  claimed: ReadonlySet<string>;
  busyKey: string | null;
  onClaim: (c: UnclaimedCandidate) => void;
  onDismiss: (c: UnclaimedCandidate) => void;
  onRestore: (key: string) => void;
  /** 판정에 쓴 계약(설계사가 넣은 해지·실효일을 얹은 것) */
  policies?: readonly UnclaimedPolicy[];
  lapsedPolicies?: readonly LapsedPolicy[];
  /** 없으면 해지·실효일을 넣을 수 없다(결정 묶음을 못 풂) */
  onSetEnd?: (policyId: string, end: string | null) => void;
}) {
  // 해지·실효 계약(또는 소멸 보장): 해지일을 넣기 전에는 살아 있던 때 사고인지 알 수 없다 → 접어 두고 해지일을 묻는다
  const policyOf = new Map(policies.map((p) => [p.policyId, p]));
  const lapsedOf = (c: UnclaimedCandidate): string | undefined => {
    const p = policyOf.get(c.policyId);
    return p?.status ?? p?.riders.find((r) => r.riderId === c.riderId)?.status;
  };
  const live = result.candidates.filter((c) => !lapsedOf(c));
  const lapsed = result.candidates.filter((c) => lapsedOf(c));
  const claimable = live.filter((c) => c.tier === 'claimable');
  const needsCheck = live.filter((c) => c.tier === 'needs_check');
  const claimableTotal = claimable.reduce((a, c) => a + (c.estimate.amount ?? 0), 0);
  const dismissed = result.excluded.filter((x) => x.reason === 'dismissed');
  const others = result.excluded.filter((x) => x.reason !== 'dismissed');
  const { notInsured } = submission.insurance.skipped;
  const insurerOf = (policyId: string) => policyOf.get(policyId)?.insurerName ?? '';
  // 엔진의 '해당 없음' 판정과 같은 기준: 지금 있는 실손 외래 후보 key. 옛 key(입원·외래 구분 없음)가 이것과 같으면 외래 결정이라
  // 같은 날 입원 줄에 "청구 작성함"을 띄우지 않는다
  const liveKeys = new Set(
    [...result.candidates, ...result.excluded]
      .filter((x) => x.standardCode === 'SILSON' && !x.key.endsWith('|inpatient'))
      .map((x) => x.key),
  );
  // 진료(사건일·기관)로 묶는다. 묶음 순서는 정렬된 후보에서 처음 나온 순서(기한 임박·금액 순)를 따른다
  const groups = (items: UnclaimedCandidate[]) => {
    const by = new Map<string, UnclaimedCandidate[]>();
    for (const c of items) {
      const k = `${c.event.date}|${c.event.provider}`;
      by.set(k, [...(by.get(k) ?? []), c]);
    }
    return [...by.entries()];
  };
  const list = (items: UnclaimedCandidate[], empty: string) =>
    items.length === 0 ? (
      <p className={page.muted}>{empty}</p>
    ) : (
      <ul className={styles.list}>
        {groups(items).map(([k, g]) => (
          <EventGroup
            key={k}
            items={g}
            insurerOf={insurerOf}
            statusOf={lapsedOf}
            claimed={claimed}
            liveKeys={liveKeys}
            busy={busyKey !== null}
            onClaim={onClaim}
            onDismiss={onDismiss}
          />
        ))}
      </ul>
    );

  return (
    <Panel title={`② 결과 (${submission.fetchedAt.slice(0, 10)} 조회)`}>
      <div className={page.stack}>
        {result.paymentCheck === 'unavailable' ? (
          <Notice tone="warning">지급 내역을 받지 못해 실손은 판정하지 않았습니다.</Notice>
        ) : null}
        <section aria-labelledby="uc-claimable">
          <h3 id="uc-claimable" className={styles.title}>
            실손 · 청구 가능{' '}
            <span className={page.muted}>
              {claimable.length}건 합계 {won(claimableTotal)}
            </span>
          </h3>
          {list(claimable, '청구할 수 있는 실손 건이 없습니다.')}
        </section>
        <section aria-labelledby="uc-check">
          <h3 id="uc-check" className={styles.title}>
            정액 · 확인 필요{' '}
            <span className={page.muted}>
              진료 {groups(needsCheck).length}건 · 특약 {needsCheck.length}개
            </span>
          </h3>
          {list(needsCheck, '확인할 정액 건이 없습니다.')}
        </section>
        {lapsed.length > 0 || lapsedPolicies.length > 0 ? (
          <details className={styles.fold} aria-label="해지·실효 계약">
            <summary>
              해지·실효 계약·소멸 특약 {lapsedPolicies.length}개 · 해지일 확인 필요 진료 {groups(lapsed).length}건
            </summary>
            <div className={page.stack}>
              <p className={page.muted}>
                내보험다보여는 해지·실효일을 주지 않습니다. 보험사에서 확인한 날을 넣으면 그날 뒤 사고는 빠지고, 앞
                사고는 위 목록으로 옮겨집니다.
              </p>
              <ul className={styles.list}>
                {lapsedPolicies.map(({ policy: p, rider, end, aliveUntil }) => (
                  <li key={rider?.riderId ?? p.policyId} className={styles.row}>
                    <span>
                      {p.insurerName} {p.productName}
                      {rider ? ` · ${rider.riderName}` : ''}{' '}
                      <span className={page.muted}>{(rider ? rider.status : p.status) ?? '해지·실효'}</span>
                      {aliveUntil ? (
                        <span className={page.muted}> · 실손 지급 기록상 최소 {aliveUntil}까지 유지</span>
                      ) : null}
                    </span>
                    <DatePicker
                      aria-label={
                        rider
                          ? `${p.insurerName} ${p.productName} ${rider.riderName} 소멸일`
                          : `${p.insurerName} ${p.productName} 해지·실효일`
                      }
                      value={end}
                      min={rider?.startDate ?? p.startDate}
                      max={submission.fetchedAt.slice(0, 10)}
                      placeholder={rider ? '소멸일' : '해지·실효일'}
                      disabled={!onSetEnd || busyKey !== null}
                      onChange={(v) => onSetEnd?.(rider?.riderId ?? p.policyId, v)}
                    />
                  </li>
                ))}
              </ul>
              {list(lapsed, '해지일을 확인할 진료가 없습니다.')}
            </div>
          </details>
        ) : null}

        <details className={styles.fold}>
          <summary>해당 없음 {dismissed.length}건</summary>
          <ul className={styles.list}>
            {dismissed.map((x) => (
              <li key={x.key} className={styles.row}>
                <span>
                  {x.eventDate} {x.provider} {x.label}
                </span>
                <Button variant="ghost" disabled={busyKey !== null} onClick={() => onRestore(x.key)}>
                  되돌리기
                </Button>
              </li>
            ))}
          </ul>
        </details>
        <details className={styles.fold}>
          <summary>판정하지 못한 특약 {result.notEvaluated.length}개</summary>
          <ul className={styles.list}>
            {result.notEvaluated.map((n) => (
              <li key={`${n.policyId}|${n.riderId}`} className={styles.row}>
                {n.riderName} <span className={page.muted}>{n.reason}</span>
              </li>
            ))}
          </ul>
          {submission.insurance.skipped.unmatchedRiders > 0 ? (
            <p className={page.muted}>보장 이름을 맞추지 못한 특약 {submission.insurance.skipped.unmatchedRiders}개</p>
          ) : null}
        </details>
        <details className={styles.fold}>
          <summary>제외된 건 {others.length}건</summary>
          <ul className={styles.list}>
            {others.map((x) => (
              <li key={x.key} className={styles.row}>
                {x.eventDate} {x.provider} {x.label}{' '}
                <span className={page.muted}>
                  {REASON[x.reason]}
                  {x.detail ? ` · ${x.detail}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {notInsured > 0 ? <p className={page.muted}>본인이 피보험자가 아닌 계약 {notInsured}개</p> : null}
        </details>
      </div>
    </Panel>
  );
}
