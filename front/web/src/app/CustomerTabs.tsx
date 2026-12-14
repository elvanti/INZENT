// 고객 상세의 탭 묶음 조합: 고객 제출본을 한 번 열어 [가입내역](보장분석 포함)·[미청구 보험금]·[고지의무]·[자동차보험]이 나눠 쓰고, [청구 이력]·[관계]는 customers 구역, [상담 이력]은 sales,
// [바인더 속지]는 그 고객 속지를 만든다. 미청구 조회 [링크 만들기]는 머리줄 [수정] 옆에 붙는다(renderCustomerActions).
// 탭 내용은 각 feature 의 공개 면에서 가져온다(customers 가 직접 가져오면 순환이 된다).
import { useEffect, useRef, type ReactNode } from 'react';
import { Navigate, useLocation, useParams, useSearchParams } from 'react-router';
import { Notice, Panel, Tabs } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { BinderTab } from '../features/binder';
import { CarCards } from '../features/car-insurance';
import { CoverageSection } from '../features/coverage-analysis';
import { TO_TABS, useListPoliciesQuery } from '../features/customers';
import { DisclosureTab } from '../features/disclosure';
import { CustomerConsultations } from '../features/sales';
import { ContractCards, LinkButton, UnclaimedTab, useCustomerSubmission } from '../features/unclaimed';

// 보장분석은 탭이 아니라 [가입내역] 안에 있다(2026-12-11 사용자 결정). 옛 ?tab=coverage 는 가입내역으로 연다
const TABS = ['policies', 'unclaimed', 'disclosure', 'car', 'claims', 'consultations', 'relations', 'binder'] as const;
type Tab = (typeof TABS)[number];
const isTab = (v: string | null): v is Tab => (TABS as readonly (string | null)[]).includes(v);

type Slots = { policies: ReactNode; claims: ReactNode; relations: ReactNode };
const NO_POLICIES: never[] = [];

export function CustomerTabs({ customerId, policies, claims, relations }: { customerId: string } & Slots) {
  const data = useCustomerSubmission(customerId);
  const saved = useListPoliciesQuery({ id: customerId }).data?.items ?? NO_POLICIES;
  const [params, setParams] = useSearchParams();
  const raw = params.get('tab');
  const tab: Tab = isTab(raw) ? raw : 'policies';
  const tabsRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const toTabs = (location.state as { toTabs?: boolean } | null)?.toTabs === true;
  useEffect(() => {
    if (toTabs) tabsRef.current?.scrollIntoView({ block: 'start' });
  }, [toTabs, location.key]);
  const choose = (v: Tab) =>
    setParams(
      (p) => {
        p.set('tab', v);
        return p;
      },
      { replace: true },
    );
  return (
    <div className={page.stack}>
      {data.kind === 'error' ? (
        <Notice role="alert" tone="danger">
          {data.message}
        </Notice>
      ) : null}
      <div ref={tabsRef}>
        <Tabs
          aria-label="고객 조회 결과"
          value={tab}
          onValueChange={choose}
          items={[
            {
              value: 'policies',
              label: '가입내역',
              content: (
                // 조회한 보험(내보험다보여)과 직접 등록한 증권을 한 구역에
                <div className={page.stack}>
                  <Panel title="보험 내역">
                    <div className={page.stack}>
                      <ContractCards data={data} />
                      {policies}
                    </div>
                  </Panel>
                  <CoverageSection customerId={customerId} data={data} saved={saved} />
                </div>
              ),
            },
            {
              value: 'unclaimed',
              label: '미청구 보험금',
              content: <UnclaimedTab customerId={customerId} data={data} />,
            },
            {
              value: 'disclosure',
              label: '고지의무',
              content: <DisclosureTab customerId={customerId} data={data} />,
            },
            {
              value: 'car',
              label: '자동차보험',
              content: <CarCards data={data} />,
            },
            { value: 'claims', label: '청구 이력', content: claims },
            {
              value: 'consultations',
              label: '상담 이력',
              content: <CustomerConsultations customerId={customerId} />,
            },
            { value: 'relations', label: '관계', content: relations },
            { value: 'binder', label: '바인더 속지', content: <BinderTab customerId={customerId} /> },
          ]}
        />
      </div>
    </div>
  );
}

export const renderCustomerActions = (customerId: string) => <LinkButton customerId={customerId} />;

export const renderCustomerTabs = (customerId: string, slots: Slots) => (
  // key: 고객을 옮기면 탭 상태(열어 둔 제출본·결정)를 버린다
  <CustomerTabs key={customerId} customerId={customerId} {...slots} />
);

/** 옛 주소 /customers/:id/unclaimed(청구 작성에서 돌아오는 길·알림 링크) → 고객 상세 [미청구 보험금] 탭 */
export function UnclaimedRedirect() {
  const { id = '' } = useParams();
  return <Navigate replace to={`/customers/${id}?tab=unclaimed`} state={TO_TABS} />;
}
