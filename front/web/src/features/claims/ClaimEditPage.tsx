import { useParams, useSearchParams } from 'react-router';
import { ClaimEdit } from './components/ClaimEdit';

/** 청구 작성(/claims/new, ?customerId=&insurer=&accidentDate=)·수정(/claims/:id/edit). key = 청구가 바뀌면 화면 상태(복호화한 민감 값 포함)를 버리고 새로 그린다 */
export function ClaimEditPage() {
  const { id } = useParams();
  const [query] = useSearchParams();
  return <ClaimEdit key={id ?? 'new'} id={id} preset={query.get('customerId')} query={query} />;
}
