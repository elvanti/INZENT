import { AuthCard } from '@inzent/ui';
import { CustomerSteps } from './components/CustomerSteps';

/** 고객 링크(/unclaimed#t=…): 로그인 없이 본인 휴대폰에서 진료 내역·보험 계약을 불러와 담당 설계사에게 보낸다 */
export function UnclaimedPublicPage() {
  return (
    <AuthCard title="보험금 조회">
      <CustomerSteps />
    </AuthCard>
  );
}
