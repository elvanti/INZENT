import { useParams } from 'react-router';
import { CustomerDetail } from '../features/customers';

export function CustomerDetailPage() {
  const { id } = useParams();
  return <CustomerDetail id={id!} />;
}
