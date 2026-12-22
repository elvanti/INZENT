import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  CLAIM_BULK_SKIP_LABELS,
  CLAIM_LINE_LABELS,
  CLAIM_STATUS_LABELS,
  CLAIM_TAB_LABELS,
  CLAIM_TABS,
  claimRowsToCsv,
  SELECTABLE_LINES,
  type ClaimTab,
  type InsuranceLine,
} from '@inzent/shared';
import {
  Badge,
  Button,
  Checkbox,
  ChevronDownIcon,
  ChevronSelectorIcon,
  CloseIcon,
  DotIcon,
  DownloadIcon,
  EmptyState,
  InlineNotice,
  Notice,
  PageHeader,
  Pagination,
  Panel,
  PlusIcon,
  SearchIcon,
} from '@inzent/ui';
import listStyles from '@inzent/ui/styles/list.module.css';
import pageStyles from '@inzent/ui/styles/page.module.css';
import {
  useCheckClaimsBulkSendMutation,
  useLazyExportClaimsQuery,
  useListClaimsPageQuery,
  useListInsurersQuery,
} from './api';
import { downloadText } from './browser';
import styles from './components/claims.module.css';
import { errorOf } from '../../platform/api/errors';
import { monthDay } from '../../platform/format';
import { STATUS_TONE } from './model/statusTone';
import type { CheckClaimsBulkSendApiResponse, ListClaimsApiArg } from '../../platform/api/generated';

const PAGE = 20;
type Plan = CheckClaimsBulkSendApiResponse;
type SortKey = NonNullable<ListClaimsApiArg['sort']>;
type Sort = { key: SortKey; dir: 'asc' | 'desc' };
const CHANNEL_LABELS = { popbill_fax: '팩스 자동', self_manual: '직접 발송' } as const;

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

/** 청구 목록(탭·검색·거르기·정렬·페이지), 청구내역 엑셀(가린 표), 전송 점검 */
export function ClaimsPage() {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClaimTab>('all');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [line, setLine] = useState<InsuranceLine | ''>('');
  const [insurerId, setInsurerId] = useState<number | null>(null);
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
    sort: sort?.key,
    dir: sort?.dir,
  });
  const [exportClaims, exporting] = useLazyExportClaimsQuery();
  const [check, checking] = useCheckClaimsBulkSendMutation();
  const insurers = useInsurerOptions(line);
  const data = list.currentData;
  const total = data?.total ?? 0;
  const items = data?.items ?? [];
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

  // 표 머리를 누르면 그 열로 정렬, 다시 누르면 반대 방향
  const sortHead = (key: SortKey, label: string) => {
    const on = sort?.key === key ? sort.dir : null;
    return (
      <th scope="col" aria-sort={on ? (on === 'asc' ? 'ascending' : 'descending') : undefined}>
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
          <ChevronSelectorIcon aria-hidden="true" />
        </button>
      </th>
    );
  };
  const insurerText = (names: string[]) =>
    names.length === 0 ? '-' : names.length === 1 ? names[0] : `${names[0]} 외 ${names.length - 1}`;

  return (
    <>
      <PageHeader
        title="청구서 목록"
        actions={
          <>
            <Button
              variant="secondary"
              icon={<DownloadIcon />}
              onClick={() => void onExport()}
              disabled={exporting.isFetching}
            >
              엑셀 다운로드
            </Button>
            <Button icon={<PlusIcon />} onClick={() => navigate('/claims/new')}>
              새 청구서
            </Button>
          </>
        }
      />
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      <section className={listStyles.card} aria-label="청구서">
        <div className={styles.tabs} role="tablist" aria-label="청구 구분">
          {CLAIM_TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              className={styles.tab}
              aria-selected={t === tab}
              onClick={() => {
                setTab(t);
                reset();
              }}
            >
              {CLAIM_TAB_LABELS[t]}
              {data ? (
                <span className={styles.tabCount} aria-label={`${data.tabCounts[t]}건`}>
                  {data.tabCounts[t]}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className={`${listStyles.toolbar} ${styles.toolbar}`}>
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
              aria-label="고객명 검색"
              placeholder="고객명으로 찾기"
              type="search"
              autoComplete="off"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              maxLength={50}
            />
          </form>
          <span className={styles.filter}>
            <select
              aria-label="업권"
              value={line}
              onChange={(e) => {
                setLine(e.target.value as InsuranceLine | '');
                setInsurerId(null);
                reset();
              }}
            >
              <option value="">업권: 전체</option>
              {SELECTABLE_LINES.map((l) => (
                <option key={l} value={l}>
                  업권: {CLAIM_LINE_LABELS[l]}
                </option>
              ))}
            </select>
            <ChevronDownIcon aria-hidden="true" />
          </span>
          <span className={styles.filter}>
            <select
              aria-label="보험사"
              value={insurerId ?? ''}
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
          </span>
        </div>
        {picked.length > 0 ? (
          <div className={styles.selection}>
            <span className={styles.selectionInfo}>
              <span>
                <strong>{picked.length}건</strong> 선택됨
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
                <CloseIcon aria-hidden="true" />
              </button>
            </span>
            <Button variant="secondary" onClick={() => void onCheck()} disabled={checking.isLoading}>
              전송 점검
            </Button>
          </div>
        ) : null}
        {plan ? (
          <div className={listStyles.state}>
            <Panel title="전송 점검">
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
              query || line || insurerId
                ? '조건에 맞는 청구가 없습니다.'
                : tab === 'all'
                  ? '아직 작성한 청구가 없습니다.'
                  : `${CLAIM_TAB_LABELS[tab]} 청구가 없습니다.`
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
                    {sortHead('name', '피보험자')}
                    {sortHead('line', '보험 종류')}
                    {sortHead('insurer', '보험사')}
                    {sortHead('status', '상태')}
                    {sortHead('date', '청구일')}
                    {sortHead('channel', '전송 방식')}
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => (
                    <tr key={c.id} className={picked.includes(c.id) ? styles.picked : undefined}>
                      <td className={styles.pickCell}>
                        <Checkbox
                          labelHidden
                          label={`${c.claimNo}번 고르기`}
                          checked={picked.includes(c.id)}
                          onCheckedChange={() => toggle(c.id)}
                        />
                      </td>
                      <td>
                        {/* 줄 전체를 누를 수 있게 링크를 줄 크기로 늘린다(CSS) */}
                        <Link to={`/claims/${c.id}`} className={listStyles.rowLink}>
                          {c.insuredName}
                        </Link>
                      </td>
                      <td>{CLAIM_LINE_LABELS[c.line]}</td>
                      <td>{insurerText(c.insurerNames)}</td>
                      <td>
                        <Badge
                          size="md"
                          icon={<DotIcon />}
                          tone={STATUS_TONE[c.status as keyof typeof STATUS_TONE] ?? 'neutral'}
                        >
                          {CLAIM_STATUS_LABELS[c.status]}
                        </Badge>
                      </td>
                      <td>{monthDay(c.createdAt)}</td>
                      <td>{c.channel ? CHANNEL_LABELS[c.channel] : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className={listStyles.pages}>
              <Pagination page={page} pageCount={Math.ceil(total / PAGE)} onChange={setPage} />
            </div>
          </>
        )}
      </section>
    </>
  );
}
