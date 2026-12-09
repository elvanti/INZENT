import { useParams } from 'react-router';
import { CustomerDetail, TO_TABS, type CustomerTabsRender } from './components/CustomerDetail';

export { TO_TABS, type CustomerTabsRender };

export function CustomerDetailPage({ renderTabs }: { renderTabs?: CustomerTabsRender }) {
  const { id } = useParams();
  return <CustomerDetail id={id!} renderTabs={renderTabs} />;
}
