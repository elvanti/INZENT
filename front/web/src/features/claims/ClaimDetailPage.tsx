import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { ClaimDetail } from './components/ClaimDetail';
import { DeliveryPanel } from '../delivery';

const renderDelivery = (claimId: string) => <DeliveryPanel key={`delivery-${claimId}`} claimId={claimId} />;

/** renderMeeting: 오늘 이 고객과의 약속 안내(앱이 상담 feature 의 부품을 넣는다) */
export function ClaimDetailPage({ renderMeeting }: { renderMeeting?: (customerId: string) => ReactNode }) {
  const { id } = useParams();
  return <ClaimDetail key={id} id={id!} renderDelivery={renderDelivery} renderMeeting={renderMeeting} />;
}
