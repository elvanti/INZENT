import { AuthCard } from '@inzent/ui';
import { SignFlow } from './components/SignFlow';

export function SignPage() {
  return (
    <AuthCard title="보험금 청구 서명">
      <SignFlow />
    </AuthCard>
  );
}
