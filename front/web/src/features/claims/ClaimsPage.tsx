import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_BULK_SKIP_LABELS,
  CLAIM_LINE_LABELS,
  CLAIM_TAB_LABELS,
  CLAIM_TABS,
  claimRowsToCsv,
  SELECTABLE_LINES,
  type ClaimTab,
  type InsuranceLine,
} from '@yuzu/shared';
import {
  Avatar,
  Badge,
  Button,
  Checkbox,
  ChevronDownIcon,
  EmptyState,
  InlineNotice,
  Notice,
  PageHeader,
  Pagination,
  Panel,
  PlusIcon,
  SearchIcon,
} from '@yuzu/ui';
import listStyles from '@yuzu/ui/styles/list.module.css';
import pageStyles from '@yuzu/ui/styles/page.module.css';
import {
  useCheckClaimsBulkSendMutation,
  useLazyExportClaimsQuery,
  useListClaimsPageQuery,
  useListInsurersQuery,
  useListUrgentClaimsQuery,
} from './api';
import { downloadText } from './browser';
import { ClaimSummaryCard } from './components/ClaimSummaryCard';
import { UrgentCard } from './components/UrgentCard';
import styles from './components/claims.module.css';
import { errorOf } from '../../platform/api/errors';
import { monthDay } from '../../platform/format';
import {
  claimHref,
  claimProgress,
  claimSubLine,
  LIST_STATUS_LABELS,
  LIST_STATUS_TONES,
  LIST_TAB_LABELS,
} from './model/progress';
import type { CheckClaimsBulkSendApiResponse, ListClaimsApiArg } from '../../platform/api/generated';

const PAGE = 20;
type Plan = CheckClaimsBulkSendApiResponse;
type SortKey = NonNullable<ListClaimsApiArg['sort']>;
type Sort = { key: SortKey; dir: 'asc' | 'desc' };
/** 청구일 거르기: 최근 며칠 */
const DAY_FILTERS = [
  { days: 7, label: '최근 7일' },
  { days: 30, label: '최근 30일' },
  { days: 90, label: '최근 3개월' },
  { days: 365, label: '최근 1년' },
] as const;

function PlanList({ label, items }: { label: string; items: Plan['send'] }) {
  if (items.length === 0) return null;
  return (
    <>
      <h3 className={pageStyles.subtitle}>{label}</h3>
      <ul className={pageStyles.bullets} aria-label={label}>
        {items.map((c) => (
          <li key={c.id}>
            <Link to={`/claims/${c.id}`}>
              {c.claimNo}번 · {c.insuredName}
            </Link>{' '}
            (보험사 {c.targetCount}곳)
          </li>
        ))}
      </ul>
    </>
  );
}

/** 보험사 거르기 칸: 고른 업권의 보험사, 업권이 전체면 고를 수 있는 업권의 보험사를 모두 */
function useInsurerOptions(line: InsuranceLine | '') {
  const life = useListInsurersQuery({ line: 'life' });
  const nonLife = useListInsurersQuery({ line: 'non_life' });
  const dental = useListInsurersQuery({ line: 'dental' });
  const byLine: Partial<Record<InsuranceLine, typeof life>> = { life, non_life: nonLife, dental };
  const lists = line ? [byLine[line]] : Object.values(byLine);
  const seen = new Map<number, string>();
  for (const q of lists) for (const i of q?.data?.items ?? []) seen.set(i.id, i.shortName);
  return [...seen].sort((a, b) => a[1].localeCompare(b[1], 'ko')).map(([id, name]) => ({ id, name }));
}

/**
 * 보험금 청구 목록(시안 08 청구 목록-01): 전체 청구 건수 · 급한 일 카드, 탭·검색·거르기·정렬·페이지 표,
 * 청구내역 엑셀(가린 표), 일괄 전송 점검. 줄 단추는 상세 화면의 그 구역으로 간다.
 */
export function ClaimsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClaimTab>('all');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [line, setLine] = useState<InsuranceLine | ''>('');
  const [insurerId, setInsurerId] = useState<number | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [sort, setSort] = useState<Sort | null>(null);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = useListClaimsPageQuery({
    tab,
    limit: PAGE,
    offset: page * PAGE,
    q: query || undefined,
    line: line || undefined,
    insurerId: insurerId ?? undefined,
    days: days ?? undefined,
    sort: sort?.key,
    dir: sort?.dir,
  });
  // 위 카드의 건수는 거르기와 무관한 전체(거르지 않은 첫 쪽과 같은 요청이라 그때는 한 번만 받는다)
  const overall = useListClaimsPageQuery({ tab: 'all', limit: PAGE, offset: 0 });
  const urgent = useListUrgentClaimsQuery();
  const [exportClaims, exporting] = useLazyExportClaimsQuery();
  const [check, checking] = useCheckClaimsBulkSendMutation();
  const insurers = useInsurerOptions(line);
  const data = list.currentData;
  const total = data?.total ?? 0;
  const items = data?.items ?? [];
  const nowMs = Date.now();
  // 뒤 페이지가 (그 사이 삭제로) 비었으면 앞 페이지로 물러난다
  const emptyLater = page > 0 && data?.items.length === 0;
  useEffect(() => {
    if (emptyLater) setPage((p) => Math.max(0, Math.min(p - 1, Math.ceil(total / PAGE) - 1)));
  }, [emptyLater, total]);

  /** 조건이 바뀌면 첫 쪽부터 */
  const reset = () => setPage(0);
  async function onExport() {
    setError(null);
    try {
      const { rows } = await exportClaims({ tab }).unwrap();
      downloadText(claimRowsToCsv(rows), `청구내역-${CLAIM_TAB_LABELS[tab]}.csv`);
    } catch (e) {
      setError(errorOf(e).message);
    }
  }
  async function onCheck() {
    setError(null);
    try {
      setPlan(await check({ body: { ids: picked } }).unwrap());
    } catch (e) {
      setError(errorOf(e).message);
    }
  }
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const pageIds = items.map((c) => c.id);
  const pickedHere = pageIds.filter((id) => picked.includes(id)).length;
  const toggleAll = () =>
    setPicked((p) =>
      pickedHere === pageIds.length ? p.filter((id) => !pageIds.includes(id)) : [...new Set([...p, ...pageIds])],
    );

  // 표 머리를 누르면 그 열로 정렬, 다시 누르면 반대 방향. 시안: 지금 정렬한 칸에만 아래 화살표(오름차순이면 뒤집는다)
  const sortHead = (key: SortKey, label: string, className?: string) => {
    const on = sort?.key === key ? sort.dir : null;
    return (
      <th scope="col" className={className} aria-sort={on ? (on === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button
          type="button"
          className={listStyles.sortButton}
          aria-label={`${label}순 정렬`}
          onClick={() => {
            setSort({ key, dir: on === 'asc' ? 'desc' : on === 'desc' ? 'asc' : key === 'date' ? 'desc' : 'asc' });
            reset();
          }}
        >
          {label}
          <ChevronDownIcon aria-hidden="true" data-dir={on ?? undefined} />
        </button>
      </th>
    );
  };
  const filtered = Boolean(query || line || insurerId || days);
  const first = page * PAGE + 1;
  const counts = overall.currentData;

  return (
    <div className={pageStyles.screen} data-control-look="soft">
      <PageHeader
        title="보험금 청구"
        actions={
          <>
            <Button
              variant="outline"
              className={styles.exportButton}
              onClick={() => void onExport()}
              disabled={exporting.isFetching}
            >
              엑셀 내보내기
            </Button>
            <Button icon={<PlusIcon />} className={styles.newButton} onClick={() => navigate('/claims/new')}>
              새 보험금 청구
            </Button>
          </>
        }
      />
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <div className={styles.overview}>
        {counts ? <ClaimSummaryCard tabCounts={counts.tabCounts} statusCounts={counts.statusCounts} /> : <div />}
        {urgent.currentData ? <UrgentCard items={urgent.currentData.items} nowMs={nowMs} /> : <div />}
      </div>
      <section className={listStyles.card} aria-label="청구">
        <div className={styles.tabs} role="tablist" aria-label="청구 구분">
          {CLAIM_TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              className={styles.tab}
              data-tab={t}
              aria-selected={t === tab}
              onClick={() => {
                setTab(t);
                reset();
              }}
            >
              {LIST_TAB_LABELS[t]}
              {data ? (
                <span className={styles.tabCount} aria-label={`${data.tabCounts[t]}건`}>
                  {data.tabCounts[t]}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className={`${listStyles.toolbar} ${styles.toolbar}`}>
          <div className={styles.toolbarStart}>
            <form
              className={`${listStyles.search} ${styles.search}`}
              role="search"
              onSubmit={(e) => {
                e.preventDefault();
                reset();
                setQuery(q.trim());
              }}
            >
              <button type="submit" className={listStyles.searchButton} aria-label="검색">
                <SearchIcon aria-hidden="true" />
              </button>
              <input
                className={listStyles.searchInput}
                aria-label="고객 이름 검색"
                placeholder="고객 이름 검색"
                type="search"
                autoComplete="off"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                maxLength={50}
              />
            </form>
            <div className={listStyles.filters}>
              <label className={listStyles.filter}>
                <select
                  aria-label="보험 종류"
                  value={line}
                  data-active={line ? '' : undefined}
                  onChange={(e) => {
                    setLine(e.target.value as InsuranceLine | '');
                    setInsurerId(null);
                    reset();
                  }}
                >
                  <option value="">보험 종류: 전체</option>
                  {SELECTABLE_LINES.map((l) => (
                    <option key={l} value={l}>
                      보험 종류: {CLAIM_LINE_LABELS[l]}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon aria-hidden="true" />
              </label>
              <label className={listStyles.filter}>
                <select
                  aria-label="보험사"
                  value={insurerId ?? ''}
                  data-active={insurerId ? '' : undefined}
                  onChange={(e) => {
                    setInsurerId(e.target.value ? Number(e.target.value) : null);
                    reset();
                  }}
                >
                  <option value="">보험사: 전체</option>
                  {insurers.map((i) => (
                    <option key={i.id} value={i.id}>
                      보험사: {i.name}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon aria-hidden="true" />
              </label>
              <label className={listStyles.filter}>
                <select
                  aria-label="청구일"
                  value={days ?? ''}
                  data-active={days ? '' : undefined}
                  onChange={(e) => {
                    setDays(e.target.value ? Number(e.target.value) : null);
                    reset();
                  }}
                >
                  <option value="">청구일: 전체</option>
                  {DAY_FILTERS.map((f) => (
                    <option key={f.days} value={f.days}>
                      청구일: {f.label}
                    </option>
                  ))}
                </select>
                <ChevronDownIcon aria-hidden="true" />
              </label>
            </div>
          </div>
          {picked.length > 0 ? (
            <div className={styles.selection}>
              <span className={styles.selectionCount} aria-live="polite">
                {picked.length}건 선택
              </span>
              <button
                type="button"
                className={styles.clear}
                onClick={() => {
                  setPicked([]);
                  setPlan(null);
                }}
              >
                선택 해제
              </button>
              <Button className={styles.checkButton} onClick={() => void onCheck()} disabled={checking.isLoading}>
                일괄 전송 점검
              </Button>
            </div>
          ) : null}
        </div>
        {plan ? (
          <div className={styles.plan}>
            <Panel title="일괄 전송 점검">
              <p className={pageStyles.muted}>
                보낼 수 있음 {plan.send.length}건 · 다시 보낼 것 {plan.retry.length}건 · 못 보냄 {plan.skipped.length}건
                (보험사 {plan.targetCount}곳, 한 번에 {plan.max}건까지). 전송은 각 청구 화면에서 합니다.
              </p>
              <PlanList label="보낼 수 있음" items={plan.send} />
              <PlanList label="다시 보낼 것(실패한 보험사만)" items={plan.retry} />
              {plan.skipped.length > 0 ? (
                <>
                  <h3 className={pageStyles.subtitle}>못 보냄</h3>
                  <ul className={pageStyles.bullets} aria-label="못 보냄">
                    {plan.skipped.map((s) => (
                      <li key={s.id}>
                        {s.claimNo}번 · {s.insuredName}: {CLAIM_BULK_SKIP_LABELS[s.reason]}
                      </li>
                    ))}
                  </ul>
                </>
              ) : null}
            </Panel>
          </div>
        ) : null}
        {list.isError ? (
          <div className={listStyles.state}>
            <InlineNotice role="alert" tone="danger">
              {errorOf(list.error).message}
            </InlineNotice>
          </div>
        ) : !data ? (
          <p role="status" className={`${pageStyles.note} ${listStyles.state}`}>
            불러오는 중…
          </p>
        ) : items.length === 0 ? (
          <EmptyState
            title={
              filtered
                ? '조건에 맞는 청구가 없습니다.'
                : tab === 'all'
                  ? '아직 작성한 청구가 없습니다.'
                  : `${LIST_TAB_LABELS[tab]} 청구가 없습니다.`
            }
          />
        ) : (
          <>
            <div className={pageStyles.tableWrap}>
              <table className={listStyles.table} aria-label="청구 목록">
                <thead>
                  <tr>
                    <th scope="col" className={styles.pickCell}>
                      <Checkbox
                        labelHidden
                        label="이 쪽 모두 고르기"
                        checked={pickedHere === 0 ? false : pickedHere === pageIds.length ? true : 'indeterminate'}
                        onCheckedChange={toggleAll}
                      />
                    </th>
                    {sortHead('name', '고객', styles.colCustomer)}
                    {sortHead('status', '상태', styles.colStatus)}
                    {sortHead('date', '청구일', styles.colDate)}
                    <th scope="col">진행 상황</th>
                    <th scope="col" aria-label="다음 할 일" />
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => {
                    const on = picked.includes(c.id);
                    const progress = claimProgress(c, nowMs);
                    return (
                      <tr key={c.id} className={on ? styles.picked : undefined}>
                        <td className={styles.pickCell}>
                          <Checkbox
                            labelHidden
                            label={`${c.insuredName} ${c.claimNo}번 고르기`}
                            checked={on}
                            onCheckedChange={() => toggle(c.id)}
                          />
                        </td>
                        <td>
                          <span className={listStyles.nameCell}>
                            <Avatar name={c.insuredName} />
                            <span className={listStyles.who}>
                              <span className={styles.nameLine}>
                                {/* 줄 전체를 누를 수 있게 링크를 줄 크기로 늘린다(CSS) */}
                                <Link to={claimHref(c.id)} className={listStyles.rowLink}>
                                  {c.insuredName}
                                </Link>
                                <span className={styles.claimNo}>#{c.claimNo}</span>
                              </span>
                              <span className={styles.sub}>{claimSubLine(c)}</span>
                            </span>
                          </span>
                        </td>
                        <td>
                          <Badge size="lg" tone={LIST_STATUS_TONES[c.status]}>
                            {LIST_STATUS_LABELS[c.status]}
                          </Badge>
                        </td>
                        <td className={styles.date}>{monthDay(c.createdAt)}</td>
                        <td className={styles.progress} data-tone={progress.tone}>
                          {progress.text}
                        </td>
                        <td className={listStyles.rowAction}>
                          <Button
                            variant="tonal"
                            className={styles.rowButton}
                            aria-label={`${c.insuredName} ${progress.action.label}`}
                            onClick={() => navigate(claimHref(c.id, progress.action.view))}
                          >
                            {progress.action.label}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className={`${listStyles.pagesRow} ${styles.pages}`}>
              <Pagination page={page} pageCount={Math.ceil(total / PAGE)} onChange={setPage} />
              <p className={`${listStyles.range} ${styles.rangeText}`}>
                {total}건 중 {first}~{first + items.length - 1}
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
