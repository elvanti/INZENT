import { ChevronDownIcon } from '@yuzu/ui';
import type { UnclaimedResult } from '@yuzu/shared';
import { useListUnclaimedLinksQuery } from '../api';
import { manwon, unclaimedAmount } from '../model/amount';
import type { DisclosureJudgement } from '../model/disclosureItems';
import type { CustomerSubmission } from '../useCustomerSubmission';
import styles from './ResultSummary.module.css';

/** 요약 칸이 내려 보내는 카드 */
export type ResultSummaryTarget = 'policies' | 'disclosure' | 'unclaimed';

const KST_MS = 9 * 3_600_000;
/** 받은 시각(ISO)을 '오늘 09:05' 또는 '12.24 09:05'(한국 시간)로 */
function receivedAt(iso: string, nowMs = Date.now()): string {
  const at = new Date(Date.parse(iso) + KST_MS).toISOString();
  const today = new Date(nowMs + KST_MS).toISOString().slice(0, 10);
  const time = at.slice(11, 16);
  return at.slice(0, 10) === today ? `오늘 ${time}` : `${Number(at.slice(5, 7))}.${Number(at.slice(8, 10))} ${time}`;
}

/**
 * 고객 상세 [조회 결과] 맨 위 파란 요약(시안 08 고객 상세-01): 결과가 왔는지 + 가입내역·알릴의무·미청구 보험금 세 칸.
 * 칸을 누르면 아래 그 카드로 내려간다. 값은 고객 상세가 한 번 계산해 카드와 같이 쓴다.
 */
export function ResultSummary({
  customerId,
  data,
  policyCount,
  disclosure,
  unclaimed,
  onJump,
}: {
  customerId: string;
  data: CustomerSubmission;
  /** 가입내역 줄 수(조회 계약 + 저장한 증권) */
  policyCount: number;
  disclosure: DisclosureJudgement | null;
  /** null = 아직 판정 전(결정 파일을 여는 중) */
  unclaimed: UnclaimedResult | null;
  onJump: (target: ResultSummaryTarget) => void;
}) {
  const links = useListUnclaimedLinksQuery({ id: customerId });
  const submittedAt =
    links.currentData?.items.find((l) => l.status === 'submitted' && l.inputFileId)?.submittedAt ?? null;
  const title =
    data.kind === 'ok'
      ? '조회 결과가 도착했어요'
      : data.kind === 'loading'
        ? '조회 결과를 여는 중…'
        : data.kind === 'none'
          ? '아직 조회 결과가 없어요'
          : '조회 결과를 열지 못했어요';
  const line =
    data.kind === 'none'
      ? '조회 링크를 보내면 고객이 직접 보험·진료 내역을 보내요.'
      : submittedAt
        ? `${receivedAt(submittedAt)} · 고객이 직접 보냈어요`
        : null;
  const tiles: { target: ResultSummaryTarget; label: string; value: string }[] = [
    { target: 'policies', label: '가입내역', value: `${policyCount}건` },
    {
      target: 'disclosure',
      label: '알릴의무',
      value: !disclosure ? '…' : disclosure.kind === 'ok' ? `${disclosure.items.length}건` : '판정 불가',
    },
    { target: 'unclaimed', label: '미청구 보험금', value: unclaimed ? manwon(unclaimedAmount(unclaimed)) : '…' },
  ];
  return (
    <section className={styles.root} aria-label="조회 결과 요약">
      <div className={styles.head}>
        <h2 className={styles.title}>{title}</h2>
        {line ? <p className={styles.line}>{line}</p> : null}
      </div>
      {data.kind === 'ok' ? (
        <ul className={styles.tiles}>
          {tiles.map((t) => (
            <li key={t.target}>
              <button
                type="button"
                className={styles.tile}
                data-tone={t.target === 'unclaimed' ? 'raised' : undefined}
                onClick={() => onJump(t.target)}
              >
                <span className={styles.label}>{t.label}</span>
                <span className={styles.value}>{t.value}</span>
                <ChevronDownIcon aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
