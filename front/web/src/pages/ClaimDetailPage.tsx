import { useParams } from 'react-router';
import { ClaimDetail } from '../features/claims';
import { DeliveryPanel } from '../features/delivery';

export function ClaimDetailPage() {
  const { id } = useParams();
  return (
    <>
      <ClaimDetail key={id} id={id!} />
      <DeliveryPanel key={`delivery-${id}`} claimId={id!} />
    </>
  );
}
