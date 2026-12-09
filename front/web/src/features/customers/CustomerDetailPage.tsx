import { useParams } from 'react-router';
import {
  CustomerDetail,
  TO_TABS,
  type CustomerActionsRender,
  type CustomerTabsRender,
} from './components/CustomerDetail';

export { TO_TABS, type CustomerActionsRender, type CustomerTabsRender };

export function CustomerDetailPage({
  renderTabs,
  renderActions,
}: {
  renderTabs?: CustomerTabsRender;
  renderActions?: CustomerActionsRender;
}) {
  const { id } = useParams();
  return <CustomerDetail id={id!} renderTabs={renderTabs} renderActions={renderActions} />;
}
