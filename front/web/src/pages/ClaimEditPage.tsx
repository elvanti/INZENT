import { useParams } from 'react-router';
import { ClaimEdit } from '../features/claims';

/** 청구 작성(/claims/new, ?customerId=)·수정(/claims/:id/edit) */
export function ClaimEditPage() {
  const { id } = useParams();
  return <ClaimEdit id={id} preset={new URLSearchParams(location.search).get('customerId')} />;
}
