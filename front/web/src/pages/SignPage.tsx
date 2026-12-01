import { AuthCard } from '../features/auth';
import { SignFlow } from '../features/sign';

export function SignPage() {
  return (
    <AuthCard title="보험금 청구 서명">
      <SignFlow />
    </AuthCard>
  );
}
