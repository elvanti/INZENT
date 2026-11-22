import { useParams } from 'react-router';
import { ClaimDetail } from '../features/claims';
import { PARTY_ROLE_LABELS } from '../features/sign/roles';
import { SignaturePad } from '../features/sign/SignaturePad';

// 대면 서명 UI는 sign feature가 공개 면을 갖출 때까지(R39b) 여기서 주입한다
const SIGNING = { Pad: SignaturePad, roleLabels: PARTY_ROLE_LABELS };

export function ClaimDetailPage() {
  const { id } = useParams();
  return <ClaimDetail id={id!} signing={SIGNING} />;
}
