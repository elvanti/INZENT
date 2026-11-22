import { useParams } from 'react-router';
import { CustomerDetail } from '../features/customers';
import { useStepUp } from '../features/security/StepUp';

export function CustomerDetailPage() {
  const { id } = useParams();
  const ensureStepUp = useStepUp();
  return <CustomerDetail id={id!} ensureStepUp={ensureStepUp} />;
}
