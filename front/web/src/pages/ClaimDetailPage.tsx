import { useParams } from 'react-router';
import { ClaimDetail } from '../features/claims';
import { DeliveryPanel } from '../features/delivery';

export function ClaimDetailPage() {
  const { id } = useParams();
  return (
    <>
      <ClaimDetail id={id!} />
      <DeliveryPanel claimId={id!} />
    </>
  );
}
