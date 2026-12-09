import { useParams } from 'react-router';
import { CustomerDetail, type CustomerTabsRender } from './components/CustomerDetail';

export type { CustomerTabsRender };

export function CustomerDetailPage({ renderTabs }: { renderTabs?: CustomerTabsRender }) {
  const { id } = useParams();
  return <CustomerDetail id={id!} renderTabs={renderTabs} />;
}
