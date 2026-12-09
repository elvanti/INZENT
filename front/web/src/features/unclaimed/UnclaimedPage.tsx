import { Link, useParams } from 'react-router';
import { PageHeader } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useGetCustomerQuery } from '../customers';
import { LinkPanel } from './components/LinkPanel';
import { UnclaimedTab } from './UnclaimedTab';
import { useCustomerSubmission } from './useCustomerSubmission';

/** 미청구 보험금 찾기(/customers/:id/unclaimed). 고객 상세 탭이 생기면 그쪽으로 옮긴다 */
export function UnclaimedPage() {
  const { id = '' } = useParams();
  const customer = useGetCustomerQuery({ id }, { skip: !id });
  const data = useCustomerSubmission(id);
  return (
    <div className={page.stack}>
      <p>
        <Link to={`/customers/${id}`}>← 고객 상세</Link>
      </p>
      <PageHeader title="미청구 보험금 찾기" description={customer.data?.name} />
      <LinkPanel customerId={id} />
      <UnclaimedTab customerId={id} data={data} />
    </div>
  );
}
