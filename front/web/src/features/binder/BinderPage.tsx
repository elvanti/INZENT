import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { Button, Notice, PageHeader, Panel, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useGetCustomerQuery, useListCustomersQuery } from '../customers';
import { BinderEditor } from './components/BinderEditor';
import styles from './components/binder.module.css';

/** 증권 바인더 속지: 고객을 고르면 고객·설계사 정보가 채워지고, 미리보고 인쇄한다(?customer=<id> 로 바로 열 수 있다) */
export function BinderPage() {
  const [params, setParams] = useSearchParams();
  const customerId = params.get('customer');
  const customer = useGetCustomerQuery({ id: customerId ?? '' }, { skip: !customerId });
  const [q, setQ] = useState('');
  const found = useListCustomersQuery({ q, sort: 'name', limit: 5, offset: 0 }, { skip: q.trim().length === 0 });

  const pickCustomer = (id: string) => {
    setQ('');
    setParams({ customer: id }, { replace: true });
  };

  return (
    <>
      <PageHeader
        title="증권 바인더 속지"
        description="고객을 고르면 고객 이름과 담당 설계사 정보가 자동으로 들어갑니다. 칸을 고쳐 쓸 수도 있습니다."
      />
      <div className={page.stack}>
        <Panel title="고객">
          {customerId && customer.data ? (
            <div className={styles.actions}>
              <span>{customer.data.name}</span>
              <Button variant="ghost" onClick={() => setParams({}, { replace: true })}>
                다른 고객
              </Button>
            </div>
          ) : customerId && customer.isError ? (
            <Notice tone="warning">고객 정보를 불러오지 못했습니다. 다시 골라 주세요.</Notice>
          ) : null}
          {!customerId || customer.isError ? (
            <>
              <TextField label="고객 찾기" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
              {found.data && q ? (
                <ul className={page.list} aria-label="고객 검색 결과">
                  {found.data.items.map((c) => (
                    <li key={c.id}>
                      <Button variant="secondary" block onClick={() => pickCustomer(c.id)}>
                        {c.name}
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          ) : null}
        </Panel>
        <BinderEditor customerName={customerId ? (customer.data?.name ?? null) : null} />
      </div>
    </>
  );
}

/** 고객 상세 [바인더 속지] 탭: 그 고객 이름이 들어간 속지 */
export function BinderTab({ customerId }: { customerId: string }) {
  const customer = useGetCustomerQuery({ id: customerId });
  return (
    <div className={page.stack}>
      <BinderEditor customerName={customer.data?.name ?? null} />
    </div>
  );
}
