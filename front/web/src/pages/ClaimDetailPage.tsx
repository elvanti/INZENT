import { useParams } from 'react-router';
import { ClaimDetail } from '../features/claims';

export function ClaimDetailPage() {
  const { id } = useParams();
  return <ClaimDetail id={id!} />;
}
