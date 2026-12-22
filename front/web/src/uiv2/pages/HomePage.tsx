import { CLAIM_LINE_LABELS, CLAIM_STATUS_LABELS } from '@inzent/shared';
import { STATUS_TONE, useListClaimsPageQuery, type ClaimSummary } from '../../features/claims';
import { useListCustomersQuery } from '../../features/customers';
import { monthDay } from '../../platform/format';
import { useAppSelector } from '../../state/store';
import { AlertIcon, CalendarIcon, ChevronRightIcon, DocIcon, PlusIcon, SignIcon, UserIcon } from '../ui/icons';
import { Mark } from '../ui/Mark';
import s from './HomePage.module.css';

const toneOf = (c: ClaimSummary) => STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral';
const TODO: Partial<Record<ClaimSummary['status'], { text: (n: string) => string; action: string }>> = {
  failed: { text: (n) => `${n} 고객님 청구 전송에 실패했어요`, action: '다시 보내기' },
  partially_failed: { text: (n) => `${n} 고객님 청구 일부가 실패했어요`, action: '확인하기' },
  awaiting_signature: { text: (n) => `${n} 고객님 서명을 기다리고 있어요`, action: '서명 요청 보기' },
};
const today = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' }).format(new Date());

/** v2 홈(규정 "화면 틀·메뉴" 예시): 두 색 인사 + 다음 할 일(파란 면) + 청구 현황 + 최근 고객 + 최근 청구 줄 카드 */
export function HomePage() {
  const name = useAppSelector((st) => st.session.me?.user.name.trim()) ?? '';
  const recent = useListClaimsPageQuery({ tab: 'all', limit: 5, offset: 0 });
  const failed = useListClaimsPageQuery({ tab: 'failed', limit: 3, offset: 0 });
  const untact = useListClaimsPageQuery({ tab: 'untact', limit: 3, offset: 0 });
  const customers = useListCustomersQuery({ sort: 'recent', limit: 4, offset: 0 });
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
      <div className={s.greet}>
        <h1 className={s.hello}>
          안녕하세요, <span>{name ? `${name}님` : '반가워요'}</span>
        </h1>
        <div className={s.ctx}>
          <span className={s.chip}>
            <CalendarIcon size={16} />
            {today}
          </span>
          {counts && counts.untact > 0 && (
            <span className={s.chip}>
              <span className={s.live} />
              서명 대기 {counts.untact}건
            </span>
          )}
        </div>
      </div>

      <div className={s.dash}>
        <section className={s.hero} aria-label="다음 할 일">
          <Mark size={120} />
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

        <section className={s.card} aria-labelledby="h-cust">
          <div className={s.head}>
            <span className={s.ic}>
              <UserIcon />
            </span>
            <span>
              <h2 id="h-cust">최근 고객</h2>
              <p className={s.sub}>최근 고친 순</p>
            </span>
            <a className={s.go} href="/customers" aria-label="고객 목록 열기">
              <ChevronRightIcon size={16} />
            </a>
          </div>
          <ul className={s.people}>
            {(customers.data?.items ?? []).map((c) => (
              <li key={c.id}>
                <a href={`/customers/${c.id}`}>
                  <span className={s.av}>{c.name.slice(0, 1)}</span>
                  {c.name}
                  <ChevronRightIcon size={16} className={s.chev} />
                </a>
              </li>
            ))}
            {customers.data?.items.length === 0 && <li className={s.empty}>아직 고객이 없어요</li>}
          </ul>
        </section>
      </div>

      <section aria-labelledby="h-recent">
        <div className={s.listHead}>
          <h2 id="h-recent">최근 청구</h2>
          <a href="/claims">
            전체 보기 <ChevronRightIcon size={16} />
          </a>
        </div>
        <ul className={s.rows}>
          {(recent.data?.items ?? []).map((c) => (
            <li key={c.id}>
              <a className={s.row} href={`/claims/${c.id}`}>
                <span className={s.av}>{c.insuredName.slice(0, 1)}</span>
                <span className={s.who}>
                  <b>{c.insuredName}</b>
                  <small>{CLAIM_LINE_LABELS[c.line]}</small>
                </span>
                <span className={s.ins}>{c.insurerNames.join(', ') || '–'}</span>
                <span className={s.badge} data-tone={toneOf(c)}>
                  <span className={s.dot} data-tone={toneOf(c)} />
                  {CLAIM_STATUS_LABELS[c.status]}
                </span>
                <span className={s.date}>{monthDay(c.createdAt)}</span>
                <ChevronRightIcon size={16} className={s.chev} />
              </a>
            </li>
          ))}
          {recent.data?.items.length === 0 && <li className={s.emptyRow}>아직 청구서가 없어요</li>}
          {recent.isError && <li className={s.emptyRow}>청구 목록을 불러오지 못했어요</li>}
        </ul>
      </section>
    </div>
  );
}
