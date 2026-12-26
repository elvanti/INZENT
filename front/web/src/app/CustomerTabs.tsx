// 고객 상세 [조회 결과]·[상담·청구 이력] 화면 조합(시안 08 고객 상세-01, 2026-12-26).
// 조회 결과: 파란 요약 + 카드 넷(가입내역 도넛·부족한 보장·알릴의무·미청구 보험금). 고객 제출본은 여기서 한 번 열어 카드가 나눠 쓴다.
// 카드의 [전체 보기]류는 그 기능의 전체 화면(?open=)을 연다 — 예전 탭(가입내역·보장분석·고지의무·미청구·자동차보험·바인더 속지)의 기능을 그대로 쓴다.
// 이력: [청구 이력](customers)·[상담 이력](sales). [관계]는 customers 의 [기본 정보] 화면에 있다.
// 미청구 조회 [조회 링크 보내기]는 머리줄 오른쪽에 붙는다(renderCustomerActions).
// 내용은 각 feature 의 공개 면에서 가져온다(customers 가 직접 가져오면 순환이 된다).
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { ChevronLeftIcon, Notice, Panel } from '@yuzu/ui';
import page from '@yuzu/ui/styles/page.module.css';
import { BinderTab } from '../features/binder';
import { CarCards } from '../features/car-insurance';
import {
  CoverageGapCard,
  CoverageSection,
  PoliciesCard,
  policyRowsOf,
  useCoverageResult,
} from '../features/coverage-analysis';
import { TO_TABS, useListPoliciesQuery } from '../features/customers';
import { DisclosureCard, DisclosureTab } from '../features/disclosure';
import { CustomerConsultations } from '../features/sales';
import {
  carsOf,
  ContractCards,
  contractsOf,
  judgeDisclosure,
  LinkButton,
  ResultSummary,
  UnclaimedCard,
  UnclaimedTab,
  UnclaimedTodo,
  useCustomerSubmission,
  useUnclaimed,
  type ResultSummaryTarget,
} from '../features/unclaimed';
import styles from './CustomerTabs.module.css';

/** 조회 결과의 전체 화면(?open=). 예전 ?tab= 도 같은 이름이면 그 화면으로 연다 */
const OPENS = ['policies', 'coverage', 'disclosure', 'unclaimed', 'car', 'binder'] as const;
type Open = (typeof OPENS)[number];
const isOpen = (v: string | null): v is Open => (OPENS as readonly (string | null)[]).includes(v);

type Slots = { policies: ReactNode; claims: ReactNode };
const NO_POLICIES: never[] = [];

export function CustomerResults({ customerId, policies }: { customerId: string; policies: ReactNode }) {
  const data = useCustomerSubmission(customerId);
  const saved = useListPoliciesQuery({ id: customerId }).data?.items ?? NO_POLICIES;
  // 판정 결정은 여기서 한 번 연다(요약·카드·전체 화면이 같이 쓴다)
  const unclaimed = useUnclaimed(customerId, data);
  const coverage = useCoverageResult(customerId, data, saved);
  const sub = data.kind === 'ok' ? data.submission : null;
  const disclosure = useMemo(() => (sub ? judgeDisclosure(sub) : null), [sub]);
  const rows = useMemo(
    () => policyRowsOf(sub ? contractsOf(sub) : null, sub ? carsOf(sub) : null, saved),
    [sub, saved],
  );

  const [params, setParams] = useSearchParams();
  const raw = params.get('open') ?? params.get('tab');
  const open: Open | null = isOpen(raw) ? raw : null;
  const topRef = useRef<HTMLDivElement>(null);
  const policiesRef = useRef<HTMLDivElement>(null);
  const disclosureRef = useRef<HTMLDivElement>(null);
  const unclaimedRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const toTabs = (location.state as { toTabs?: boolean } | null)?.toTabs === true;
  useEffect(() => {
    if (toTabs) topRef.current?.scrollIntoView({ block: 'start' });
  }, [toTabs, location.key]);

  // 전체 화면은 뒤로 가기로 카드 화면에 돌아오게 기록을 남긴다
  const show = (v: Open | null) => {
    setParams((p) => {
      if (v) p.set('open', v);
      else p.delete('open');
      p.delete('tab');
      return p;
    });
    topRef.current?.scrollIntoView({ block: 'start' });
  };
  const jump = (target: ResultSummaryTarget) =>
    ({ policies: policiesRef, disclosure: disclosureRef, unclaimed: unclaimedRef })[target].current?.scrollIntoView({
      block: 'start',
    });
  const go = (v: Open | null) => (e: { preventDefault: () => void }) => {
    e.preventDefault();
    show(v);
  };

  if (open)
    return (
      <div ref={topRef} className={page.stack}>
        <Link to="?view=results" className={page.backLink} onClick={go(null)}>
          <ChevronLeftIcon aria-hidden="true" />
          조회 결과
        </Link>
        {data.kind === 'error' ? (
          <Notice role="alert" tone="danger">
            {data.message}
          </Notice>
        ) : null}
        {open === 'policies' ? (
          // 조회한 보험(내보험다보여)과 직접 등록한 증권을 한 구역에
          <Panel
            title="가입내역"
            actions={
              <Link to="?view=results&open=binder" onClick={go('binder')}>
                바인더 속지 만들기
              </Link>
            }
          >
            <div className={page.stack}>
              <ContractCards data={data} />
              {policies}
            </div>
          </Panel>
        ) : open === 'coverage' ? (
          <CoverageSection customerId={customerId} data={data} saved={saved} />
        ) : open === 'disclosure' ? (
          <Panel title="알릴의무">
            <DisclosureTab customerId={customerId} data={data} />
          </Panel>
        ) : open === 'unclaimed' ? (
          <UnclaimedTab data={data} state={unclaimed} />
        ) : open === 'car' ? (
          <Panel title="자동차보험">
            <CarCards data={data} />
          </Panel>
        ) : (
          <Panel title="바인더 속지">
            <BinderTab customerId={customerId} />
          </Panel>
        )}
      </div>
    );

  return (
    <div ref={topRef} className={styles.results}>
      <ResultSummary
        customerId={customerId}
        data={data}
        policyCount={rows.length}
        disclosure={disclosure}
        unclaimed={unclaimed.result}
        onJump={jump}
      />
      {data.kind === 'error' ? (
        <Notice role="alert" tone="danger">
          {data.message}
        </Notice>
      ) : null}
      <div className={styles.row}>
        <div ref={policiesRef} className={styles.cell}>
          <PoliciesCard rows={rows} loading={data.kind === 'loading'} onAdd={() => show('policies')} onOpen={show} />
        </div>
        <div className={styles.cell}>
          <CoverageGapCard result={coverage} loading={data.kind === 'loading'} onOpenAll={() => show('coverage')} />
        </div>
      </div>
      <div className={styles.row} data-split="wide">
        <div ref={disclosureRef} className={styles.cell}>
          <DisclosureCard data={data} judgement={disclosure} onOpenAll={() => show('disclosure')} />
        </div>
        <div ref={unclaimedRef} className={styles.cell}>
          <UnclaimedCard data={data} state={unclaimed} onOpenAll={() => show('unclaimed')} />
        </div>
      </div>
    </div>
  );
}

export const renderCustomerActions = (customerId: string) => <LinkButton customerId={customerId} />;

/** 고객 목록 할 일 칸: 결과가 도착한 고객은 브라우저에서 푼 '미청구 48만원 · 알릴의무 2건' */
export const renderCustomerTodo = (customerId: string, fallback: ReactNode) => (
  <UnclaimedTodo customerId={customerId} fallback={fallback} />
);

export const renderCustomerTabs = (customerId: string, view: 'results' | 'history', slots: Slots) =>
  view === 'history' ? (
    <div className={page.stack}>
      {slots.claims}
      <CustomerConsultations customerId={customerId} />
    </div>
  ) : (
    // key: 고객을 옮기면 열어 둔 제출본·결정을 버린다
    <CustomerResults key={customerId} customerId={customerId} policies={slots.policies} />
  );

/** 옛 주소 /customers/:id/unclaimed(청구 작성에서 돌아오는 길·알림 링크) → 고객 상세 [미청구 보험금] 전체 화면 */
export function UnclaimedRedirect() {
  const { id = '' } = useParams();
  return <Navigate replace to={`/customers/${id}?open=unclaimed`} state={TO_TABS} />;
}
