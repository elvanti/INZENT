import { useParams } from 'react-router';
import { CustomerDetail } from './components/CustomerDetail';

export function CustomerDetailPage() {
  const { id } = useParams();
  return <CustomerDetail id={id!} />;
}
