import { useParams } from 'react-router';
import { ClaimDetail } from './components/ClaimDetail';
import { DeliveryPanel } from '../delivery';

export function ClaimDetailPage() {
  const { id } = useParams();
  return (
    <>
      <ClaimDetail key={id} id={id!} />
      <DeliveryPanel key={`delivery-${id}`} claimId={id!} />
    </>
  );
}
