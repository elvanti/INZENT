import { CLAIM_LINE_LABELS } from '@inzent/shared';
import { useListClaimsPageQuery, type ClaimSummary } from '../../features/claims';
import { AlertIcon, ChevronRightIcon, DocIcon, PlusIcon, SignIcon } from '../ui/icons';
import { Mark } from '../ui/Mark';
import { ClaimRows } from './ClaimRows';
import { ScheduleCard } from './ScheduleCard';
import s from './HomePage.module.css';

const TODO: Partial<Record<ClaimSummary['status'], { text: (n: string) => string; action: string }>> = {
  failed: { text: (n) => `${n} 고객님 청구 전송에 실패했어요`, action: '다시 보내기' },
  partially_failed: { text: (n) => `${n} 고객님 청구 일부가 실패했어요`, action: '확인하기' },
  awaiting_signature: { text: (n) => `${n} 고객님 서명을 기다리고 있어요`, action: '서명 요청 보기' },
};

/** v2 홈(1안): 다음 할 일(파란 면) · 청구 현황 · 날짜 고르기, 아래 최근 청구 줄 카드. 인사는 화면 틀이 판 밖에 둔다 */
export function HomePage() {
  const recent = useListClaimsPageQuery({ tab: 'all', limit: 5, offset: 0 });
  const failed = useListClaimsPageQuery({ tab: 'failed', limit: 3, offset: 0 });
  const untact = useListClaimsPageQuery({ tab: 'untact', limit: 3, offset: 0 });
  const counts = recent.data?.tabCounts;
  const next = [...(failed.data?.items ?? []), ...(untact.data?.items ?? [])][0];
  const nextTodo = next && TODO[next.status];
  const stats = [
    { key: 'drafting', label: '작성 중', tone: 'info' },
    { key: 'untact', label: '서명 대기', tone: 'warning' },
    { key: 'failed', label: '전송 실패', tone: 'danger' },
    { key: 'completed', label: '완료', tone: 'success' },
  ] as const;

  return (
    <div className={s.page}>
      <div className={s.dash}>
        <section className={s.hero} aria-label="다음 할 일">
          <Mark size={180} />
          <small className={s.eyebrow}>다음 할 일</small>
          {nextTodo ? (
            <>
              <b>{nextTodo.text(next.insuredName)}</b>
              <p>
                {CLAIM_LINE_LABELS[next.line]} · {next.insurerNames.join(', ') || '보험사 미정'}
              </p>
              <a className={s.yuzuBtn} href={`/claims/${next.id}`}>
                {next.status === 'awaiting_signature' ? <SignIcon size={18} /> : <AlertIcon size={18} />}
                {nextTodo.action}
              </a>
            </>
          ) : (
            <>
              <b>밀린 일이 없어요</b>
              <p>새 청구서를 만들어 볼까요?</p>
              <a className={s.yuzuBtn} href="/claims/new">
                <PlusIcon size={18} />새 청구서
              </a>
            </>
          )}
        </section>

        <section className={s.card} aria-labelledby="h-stats">
          <div className={s.head}>
            <span className={s.ic}>
              <DocIcon />
            </span>
            <span>
              <h2 id="h-stats">청구 현황</h2>
              <p className={s.sub}>전체 {counts?.all ?? '–'}건</p>
            </span>
            <a className={s.go} href="/claims" aria-label="청구 목록 열기">
              <ChevronRightIcon size={16} />
            </a>
          </div>
          <ul className={s.stats}>
            {stats.map((st) => (
              <li key={st.key}>
                <span className={s.dot} data-tone={st.tone} />
                {st.label}
                <strong data-hot={st.key === 'failed' && (counts?.failed ?? 0) > 0 ? '' : undefined}>
                  {counts ? counts[st.key] : '–'}
                  <small>건</small>
                </strong>
              </li>
            ))}
          </ul>
        </section>

        <ScheduleCard />
      </div>

      <section aria-labelledby="h-recent">
        <div className={s.listHead}>
          <h2 id="h-recent">최근 청구</h2>
          <a href="/claims">
            전체 보기 <ChevronRightIcon size={16} />
          </a>
        </div>
        <ClaimRows items={recent.data?.items} empty="아직 청구서가 없어요" error={recent.isError} />
      </section>
    </div>
  );
}
